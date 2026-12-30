import * as Accordion from "@radix-ui/react-accordion";
import { CaretDownIcon } from "@phosphor-icons/react";
const faqs = [
    {
        question: "What is OpenMarch?",
        answer: (
            <p>
                OpenMarch is professional drill writing software built for the
                marching arts. Design, visualize and bring your shows to life
                with powerful tools for marching bands, drum corps, indoor
                percussion, winter guard and more.
            </p>
        ),
    },
    {
        question: "Is OpenMarch free?",
        answer: (
            <>
                <p>
                    Yes. The OpenMarch Editor is completely free and open
                    source. Every design feature, including 3D visualization,
                    advanced editing tools and video exports, is available
                    without a subscription or paid upgrade.
                </p>
                <p>
                    <a className="text-accent underline" href="/mobile">
                        OpenMarch: On The Move
                    </a>
                    , our mobile drill viewer, is licensed separately to
                    ensembles.
                </p>
            </>
        ),
    },
    {
        question: "What devices does the OpenMarch Editor support?",
        answer: (
            <p>
                The OpenMarch Editor runs on Windows, macOS and Linux. You can
                also write drill in your web browser. On a tablet, use the web
                version’s dedicated tablet mode.
            </p>
        ),
    },
    {
        question: "Can I import drill from other software?",
        answer: (
            <p>
                Yes. OpenMarch supports interoperability with other drill
                writing programs, allowing you to import compatible drill files
                and continue designing, editing and visualizing your existing
                shows.
            </p>
        ),
    },
    {
        question: "What makes OpenMarch different?",
        answer: (
            <p>
                OpenMarch combines a professional-grade editing suite with the
                freedom of free and open-source software. Create custom
                formations, draw individual pathways, choreograph props and
                independently time every section of your ensemble. From your
                first set to your final 3D production, every Editor feature is
                available to everyone, without subscriptions or paid upgrades.
            </p>
        ),
    },
    {
        question: "Can I design indoor and outdoor shows?",
        answer: (
            <p>
                Absolutely. OpenMarch allows you to customize your field or
                performance floor to any size or dimensions. From traditional
                football fields to indoor percussion floors, winter guard shows
                and unconventional performance spaces, you have complete control
                over your design environment.
            </p>
        ),
    },
    {
        question: "Can I visualize my drill in 3D?",
        answer: (
            <p>
                Yes. Experience your production from the audience’s perspective
                with immersive 3D environments, customizable uniforms and
                imported 3D props. Explore different viewing angles and export
                videos of your show for free.
            </p>
        ),
    },
    {
        question: "Can I synchronize drill with music?",
        answer: (
            <p>
                Yes. Import audio and MusicXML files, establish tempo changes
                and synchronize movement with musical phrases using OpenMarch’s
                advanced timeline.
            </p>
        ),
    },
    {
        question: "Can I export drill charts and coordinate sheets?",
        answer: (
            <p>
                Yes. Generate printable PDF drill charts and individual
                coordinate sheets directly from the OpenMarch Editor.
            </p>
        ),
    },
    {
        question: "How do I share drill with my performers?",
        answer: (
            <>
                <p>
                    Publish your show through OpenMarch Cloud to OpenMarch: On
                    The Move. Once performers download the show on iOS or
                    Android, they can check their coordinates and see how they
                    move within the ensemble, even offline. No student accounts
                    are required, and we do not collect student data.
                </p>
                <p>
                    <a className="text-accent underline" href="/mobile">
                        Learn more about On The Move.
                    </a>
                </p>
            </>
        ),
    },
    {
        question: "Can I use OpenMarch to teach drill writing?",
        answer: (
            <p>
                Absolutely. OpenMarch is used in university marching methods
                courses and music education programs to teach the next
                generation of drill designers. Every student has access to the
                same professional design tools at no cost.
            </p>
        ),
    },
    {
        question: "Who develops OpenMarch?",
        answer: (
            <p>
                OpenMarch is developed and maintained by our dedicated core
                team, supported by a growing online community of open-source
                contributors. Together, we work alongside educators, designers
                and performers to shape the future of drill writing software.
            </p>
        ),
    },
];

export default function FAQAccordion() {
    return (
        <Accordion.Root
            type="single"
            collapsible
            className="flex w-full flex-col gap-8"
        >
            {faqs.map((faq) => (
                <Accordion.Item
                    key={faq.question}
                    value={faq.question}
                    className="border-stroke bg-fg-1 rounded-6 border"
                >
                    <Accordion.Header>
                        <Accordion.Trigger className="text-text group text-body flex w-full items-center justify-between gap-16 px-24 py-18 text-left max-[520px]:px-16">
                            <span>{faq.question}</span>
                            <CaretDownIcon
                                size={20}
                                className="text-text-subtitle shrink-0 transition-transform duration-150 group-data-[state=open]:rotate-180"
                                aria-hidden="true"
                            />
                        </Accordion.Trigger>
                    </Accordion.Header>
                    {/* Keeps closed answers in the page, so search engines can read them */}
                    <Accordion.Content
                        forceMount
                        className="overflow-hidden data-[state=closed]:hidden"
                    >
                        <div className="text-text-subtitle text-body flex flex-col gap-12 px-24 pb-20 leading-relaxed max-[520px]:px-16">
                            {faq.answer}
                        </div>
                    </Accordion.Content>
                </Accordion.Item>
            ))}
        </Accordion.Root>
    );
}
