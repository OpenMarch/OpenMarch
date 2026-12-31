import { test as base, expect, type Page } from "@playwright/test";
import {
    addBaritone,
    checkForUpdates,
    expectInSettings,
    expectMarchers,
    expectReadyOffline,
    expectRunning,
    inSettings,
    storedFiles,
    updateNow,
    visitWithNewShow,
} from "../editor.mjs";
import { openSite, type Site } from "../site.mjs";
import {
    filesToKeep,
    listedFiles,
    newFiles,
    nextVersion,
    nightlyDir,
    offDir,
    readVersion,
    type Version,
} from "../versions.mjs";

// The web editor on the device (ADR 0028): the real build and its real service worker, against a
// site these tests can stop, redeploy and cut off. See ../README.md.

interface Versions {
    /** The site's first version */
    nightly: Version;
    /** The one a later deploy brings */
    next: Version;
}
type TestArgs = Versions & { page: Page; site: Site };

const test = base.extend<{ site: Site }, Versions>({
    nightly: [
        // eslint-disable-next-line no-empty-pattern -- Playwright reads the fixtures from it
        async ({}, use) => use(readVersion(nightlyDir)),
        { scope: "worker" },
    ],
    next: [
        async ({ nightly }, use) => use(nextVersion(nightly)),
        { scope: "worker" },
    ],
    site: async ({ nightly }, use) => {
        const site = await openSite(nightly);
        await use(site);
        await site.close();
    },
});

// The editor asks for most of its files only when they're needed, such as those that draw a PDF, so
// one missing from the list would show up offline and nowhere else
test("the service worker lists every file of the build", ({ nightly }) => {
    expect(listedFiles(nightly)).toEqual(filesToKeep(nightly));
});

test("opens with the site unreachable and keeps an edit made there", async ({
    page,
    site,
}) => {
    await visitWithNewShow(page, site.origin);
    await addBaritone(page, "B1");
    await expectReadyOffline(page);

    site.stop();
    await page.reload();
    await expectMarchers(page, ["B1"]);
    await addBaritone(page, "B2");

    await page.reload();
    await expectMarchers(page, ["B1", "B2"]);
});

/** The app's files the browser asked the site for since `takeRequests` */
const askedAgain = (site: Site) =>
    site.takeRequests().filter((file) => file.startsWith("assets/"));

/**
 * Deploys an update under the open editor and waits until all but one file of it, `heldBack`, is
 * stored. The site has sent half of that one.
 */
async function updateButOneFile({ page, site, nightly, next }: TestArgs) {
    const update = newFiles(next, nightly);
    const heldBack = update.find((file) => /\/main-.*\.js$/.test(file))!;
    const rest = update.filter((file) => file !== heldBack);
    site.deploy(next);
    const download = site.hold(heldBack);
    // The browser looks for an update after any visit to the site, here to a page the service
    // worker doesn't keep. Reopening the editor would do it too, but an editor slow to start then
    // waits for the update, and once it's cut off removes its files (#1363).
    const visit = await page.context().newPage();
    await visit.goto(`${site.origin}/auth-done.html`);
    await download.started;
    // The other downloads run beside it
    await expect
        .poll(() => storedFiles(page))
        .toEqual(expect.arrayContaining(rest));
    await visit.close();
    return { heldBack, download };
}

test("goes on with an update that was cut off", async ({
    page,
    site,
    nightly,
    next,
}) => {
    await visitWithNewShow(page, site.origin);
    await addBaritone(page, "B1");
    await expectReadyOffline(page);

    const { heldBack, download } = await updateButOneFile({
        page,
        site,
        nightly,
        next,
    });
    site.takeRequests();
    download.cut();
    // The browser may try again by itself first. Either way it asks for this one file, once.
    await inSettings(page, async () => {
        await checkForUpdates(page);
        await expectInSettings(page, `OpenMarch ${next.name} is ready.`);
    });
    expect(askedAgain(site)).toEqual([heldBack]);

    // Nothing is missing from it, nor was half a file kept: it runs from the device alone
    site.stop();
    await updateNow(page);
    await expectRunning(page, next);
    await expectMarchers(page, ["B1"]);
});

test("still opens the version before when an update was cut off", async ({
    page,
    site,
    nightly,
    next,
}) => {
    await visitWithNewShow(page, site.origin);
    await addBaritone(page, "B1");
    await expectReadyOffline(page);

    await updateButOneFile({ page, site, nightly, next });
    // Not `cut`: with the site there, the browser's own next try could finish the update
    site.stop();
    await expectNoDownload(page);
    await page.reload();
    await expectRunning(page, nightly);
    await expectMarchers(page, ["B1"]);
});

test("goes on with an update that was cut off before the editor was reopened", async ({
    page,
    site,
    nightly,
    next,
}) => {
    await visitWithNewShow(page, site.origin);
    await addBaritone(page, "B1");
    await expectReadyOffline(page);

    const { heldBack } = await updateButOneFile({ page, site, nightly, next });
    site.stop();
    await expectNoDownload(page);
    await page.reload();
    await expectRunning(page, nightly);
    // The editor has started, and had its chance to clear up
    await expectReadyOffline(page);

    site.takeRequests();
    site.start();
    await inSettings(page, async () => {
        await checkForUpdates(page);
        await expectInSettings(page, `OpenMarch ${next.name} is ready.`);
    });
    // Expected to fail from here: a bug in the app (#1363). A page that starts removes the files
    // its version doesn't need (`pruneIfAlone` in web/offline/serviceWorker.ts), and with no
    // update downloading at that moment, the ones a cut-off update left are among them. So the
    // update starts over, where ADR 0028 says it goes on from them. Once that's fixed Playwright
    // says "Expected to fail, but passed": take this call out.
    test.fail();
    expect(askedAgain(site)).toEqual([heldBack]);
});

test("switches to a new version with Update now and keeps the show", async ({
    page,
    site,
    nightly,
    next,
}) => {
    await visitWithNewShow(page, site.origin);
    await addBaritone(page, "B1");
    await expectReadyOffline(page);

    // A deploy alone changes nothing: the person runs their version until they update
    site.deploy(next);
    await page.reload();
    await expectRunning(page, nightly);
    await inSettings(page, () =>
        expectInSettings(page, `OpenMarch ${next.name} is ready.`),
    );
    await addBaritone(page, "B2");
    // Nor does one that's ready, not even when the editor is reopened
    await page.reload();
    await expectRunning(page, nightly);

    await updateNow(page);
    await expectRunning(page, next);
    await expectMarchers(page, ["B1", "B2"]);
    // What only the version before needed goes
    const replaced = newFiles(nightly, next);
    await expect
        .poll(async () =>
            (await storedFiles(page)).filter((file) => replaced.includes(file)),
        )
        .toEqual([]);
});

test("the off switch removes the stored version and keeps the show", async ({
    page,
    context,
    site,
    nightly,
}) => {
    const off = readVersion(offDir);
    await visitWithNewShow(page, site.origin);
    await addBaritone(page, "B1");
    await expectReadyOffline(page);
    expect(await storedFiles(page)).not.toEqual([]);

    // The next visit still opens the stored version. Meanwhile the browser finds the retired
    // service worker, which takes over from the one before.
    site.deploy(off);
    await page.reload();
    await expectRunning(page, nightly);
    await expect.poll(() => nightlyWorkerIsReplaced(page)).toBe(true);

    // The visit after comes from the site, and clears up. A new window and not a reload: with
    // the old page there, Chromium waits for the old service worker to be idle for 30 seconds,
    // and under Playwright, which is attached to it, it never is.
    await page.close();
    const later = await context.newPage();
    await later.goto(site.origin);
    await expectRunning(later, off);
    await expect.poll(() => storedFiles(later)).toEqual([]);
    await expectMarchers(later, ["B1"]);
    await addBaritone(later, "B2");

    // Nothing on the device answers in place of the site any more
    site.stop();
    const withoutSite = await context.newPage();
    await expect(withoutSite.goto(site.origin)).rejects.toThrow();
    await withoutSite.close();
    site.start();
    await later.reload();
    await expectMarchers(later, ["B1", "B2"]);
});

/** The browser has given up on the update it was storing, or has none */
const expectNoDownload = (page: Page) =>
    expect
        .poll(() =>
            page.evaluate(async () => {
                const registration =
                    await navigator.serviceWorker.getRegistration();
                return !!registration?.installing;
            }),
        )
        .toBe(false);

/** Another service worker is about to take over from the one that answers, or has gone already */
const nightlyWorkerIsReplaced = (page: Page) =>
    page.evaluate(async () => {
        const registration = await navigator.serviceWorker.getRegistration();
        return !registration || !!registration.waiting;
    });
