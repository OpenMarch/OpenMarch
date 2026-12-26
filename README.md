# OpenMarch

![GitHub Downloads (all assets, all releases)](https://img.shields.io/github/downloads/OpenMarch/OpenMarch/total)
![GitHub commit activity](https://img.shields.io/github/commit-activity/m/OpenMarch/OpenMarch)
![GitHub License](https://img.shields.io/github/license/OpenMarch/OpenMarch)

![OpenMarch: Limitless by Design](/.github/assets/githubbanner.jpg)

**Limitless by design.** OpenMarch is free, open-source drill writing software for anyone who designs performers in a rectangle: small marching bands, large drum corps, squad-style HBCU bands, indoor programs, and ensembles anywhere in the world. We're building the best drill writing software there is, for as many people as possible.

**[Download for macOS, Windows or Linux](https://openmarch.com/download/)** · **[Open the web editor](https://editor.openmarch.com)** · [User guide](https://openmarch.com/guides/) · [Discord](https://discord.gg/eTsQ98uZzq)

![A marching band in uniform on a football field in the OpenMarch 3D View](/apps/website/public/docs/media/3d-view/3d-marchers.dark.webp)

## What you can do with it

- **Watch your show from the stands.** The [3D View](https://openmarch.com/guides/3d-view/open-the-3d-view/) puts your marchers in uniform, in a stadium you choose, in step with the editor.
- **Follow the leader.** Draw a trail once and [the whole line walks it](https://openmarch.com/guides/paths/follow-the-leader/), each marcher turning where the one ahead turned.
- **Work your way.** Go page by page in Basic, or use the full timeline in Expert, where [a move](https://openmarch.com/guides/timeline/moves/) can start and end on any count.
- **Write to the music.** Line up counts with your audio, or [import a MusicXML score](https://openmarch.com/guides/music/musicxml/).
- **Make it yours.** [Import your own 3D models and add your guard's flag designs](https://openmarch.com/guides/3d-view/props/).
- **Hand off the busywork.** [Connect an AI agent](https://openmarch.com/guides/workspace/agents/) through the built-in MCP server (experimental). Every change it makes is one step you can undo.
- **Get it to your performers.** [Print coordinate sheets and drill charts](https://openmarch.com/guides/files/print-charts/), or [export a video](https://openmarch.com/guides/files/export-video/).

![The OpenMarch editor, with a show on the field and the timeline below it](/apps/website/public/docs/media/workspace/window-overview.dark.webp)

New here? [Write your first show](https://openmarch.com/guides/start/first-show/), or see [what's new in 0.2](https://openmarch.com/guides/start/whats-new/).

## Why open source

Free is about cost. Open is about control.

You shouldn't need to pay for a license just to fix up a piece of drill, and you shouldn't have to wait on one company to get the feature your show needs. OpenMarch's code is here for anyone to read, change and improve. More people using it means more feedback, more bugs fixed, and more people around to help when you're stuck. Universities already use it in their classrooms.

## Join the community

The tool gets people in the door. The community makes it last.

- **Get help, or help someone else** on [Discord](https://discord.gg/eTsQ98uZzq).
- **Report a bug or ask for a feature** in [GitHub Issues](https://github.com/OpenMarch/OpenMarch/issues), or from inside the app.
- **Try features early** with the latest pre-release on the [releases page](https://github.com/OpenMarch/OpenMarch/releases). Pre-releases can be unstable, so keep a copy of your show.
- **Follow along** on the [blog](https://openmarch.com/blog/).

## Contribute

Want something OpenMarch doesn't do yet? Build it and open a pull request. We're glad to merge good, low-risk changes.

Start with the [contributing guide](CONTRIBUTING.md) and the [developer docs](https://openmarch.com/developers/codebase/). By contributing, you agree to the [Contributor License Agreement](CONTRIBUTOR_LICENSE_AGREEMENT.md). AI coding agents should read [AGENTS.md](AGENTS.md) first.

### Run it locally

<!---
Please update the website's dev docs if you're updating anything important
apps/website/src/content/docs/developers
-->

We use a monorepo with Turbo, pnpm 10.11.0, and Node.js 24. The main commands are:

```bash
# Install packages
pnpm install

# Run electron & vite
pnpm desktop dev

# Run the website's astro dev server
pnpm site dev

# Run the design system playground
pnpm ui dev

# Fix
pnpm fix
# or individually:
pnpm format
pnpm lint
pnpm spellcheck

# can also run tasks in specific packages
pnpm desktop lint
```

> [!NOTE]
> If you're having issues with the desktop app's database when running the dev server or installing, try following [these steps](https://github.com/Automattic/node-canvas?tab=readme-ov-file#compiling) and doing a clean `pnpm install`.

See all commands in each project's `package.json`.

### Stack

- **App framework** - Electron
- **Frontend** - React
- **State** - Zustand & TanStack Query
- **Styling / UI** - Radix & Tailwind
- **Testing** - Vitest & Playwright

## How OpenMarch is funded

The drill writing app is free. [OpenMarch: On The Move](https://openmarch.com/mobile/), our mobile app that puts drill, coordinates and music on performers' phones, helps fund its development. You can also support us on [Patreon](https://www.patreon.com/c/openmarch).

## License

OpenMarch is written under the [AGPL-3.0 license](LICENSE).
All code written for this project will forever and always be open and accessible.
