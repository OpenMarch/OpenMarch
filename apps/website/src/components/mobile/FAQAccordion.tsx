import * as Accordion from "@radix-ui/react-accordion";
import { CaretDownIcon } from "@phosphor-icons/react";
import {
    CURRENT_SEASON_ENDS,
    FREE_SEATS_PER_ENSEMBLE,
    NEW_ENSEMBLES_FROM,
    PREVIOUS_SEASON_ENDS,
    SALES_EMAIL,
    SEAT_PRICE_LABEL,
} from "@/lib/seats";

const salesLink = (
    <a href={`mailto:${SALES_EMAIL}`} className="text-accent underline">
        {SALES_EMAIL}
    </a>
);

const faqs = [
    {
        question: "Hi guys",
        answer: <p>:3</p>,
    },
    {
        question: "Hi guys",
        answer: <p>:3</p>,
    },
    {
        question: "Hi guys",
        answer: <p>:3</p>,
    },
    {
        question: "Hi guys",
        answer: <p>:3</p>,
    },
    {
        question: "Hi guys",
        answer: <p>:3</p>,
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
                    <Accordion.Content className="overflow-hidden">
                        <div className="text-text-subtitle text-body flex flex-col gap-12 px-24 pb-20 leading-relaxed max-[520px]:px-16">
                            {faq.answer}
                        </div>
                    </Accordion.Content>
                </Accordion.Item>
            ))}
        </Accordion.Root>
    );
}
