import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Marcher from "@/global/classes/Marcher";
import {
    drillNumberClashes,
    isDrillNumberInRange,
    lowestUnusedDrillNumber,
    nextDrillNumbers,
} from "@/global/drillNumbers";
import {
    getSectionObjectByName,
    SECTIONS,
    getTranslatedSectionName,
} from "@/global/classes/Sections";
import * as Form from "@radix-ui/react-form";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTriggerButton,
    Button,
    Input,
    Switch,
    TextArea,
    Tabs,
    TabsList,
    TabItem,
    TabContent,
} from "@openmarch/ui";
import { useSidebarModalStore } from "@/stores/SidebarModalStore";
import { MarcherListContents } from "./MarchersModal";
import FormField from "../ui/FormField";
import { T, useTranslate } from "@tolgee/react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
    allMarcherRowsQueryOptions,
    marcherQueryByIdOptions,
    createMarchersMutationOptions,
    updateMarchersMutationOptions,
} from "@/hooks/queries";
import { NewMarcherArgs } from "@/db-functions";
import { FileCsvIcon, LockSimpleIcon } from "@phosphor-icons/react";
import MarcherCsvImportForm from "./csv/MarcherCsvImportForm";

export type MarcherAddMethod = "manual" | "csv";

export interface MarcherFormProps {
    disabledProp?: boolean;
    /** Leaves out the CSV tab's note on undoing an import */
    hideInfoNote?: boolean;
    skipSidebarContent?: boolean;
    onMarchersCreate?: (newMarchers: NewMarcherArgs[]) => void;
    existingMarchers?: Marcher[];
    wizardMode?: boolean;
    marcherIdToEdit?: number;
    /** Which add option is selected when the form opens. Ignored while editing. */
    initialAddMethod?: MarcherAddMethod;
}

/** The stored section name (never the translated one: it's saved with each marcher) */
const defaultSection = () => SECTIONS.Other.name;

const defaultDrillPrefix = "-";
const defaultDrillOrder = 1;
const defaultQuantity = 1;

/** Ties an input to its {@link FieldError} while there's something wrong with it */
const errorProps = (id: string, message: string) =>
    message ? { "aria-invalid": true, "aria-describedby": id } : {};

/** What's wrong with the field above it, which keeps the button disabled */
const FieldError = ({ id, message }: { id: string; message: string }) =>
    message && (
        <p
            id={id}
            role="alert"
            className="text-sub text-red -mt-8 px-12 text-right"
        >
            {message}
        </p>
    );

// eslint-disable-next-line react/prop-types, max-lines-per-function
const MarcherForm: React.FC<MarcherFormProps> = ({
    disabledProp = false,
    hideInfoNote = false,
    skipSidebarContent = false,
    onMarchersCreate,
    existingMarchers,
    wizardMode = false,
    marcherIdToEdit,
    initialAddMethod = "manual",
}) => {
    // Stored as the raw string so the field can be emptied while typing. Keep
    // this input controlled: resetForm() calls formRef.current.reset(), which
    // changes the DOM value without notifying React. An uncontrolled input
    // leaves React's internal value tracker stale, and it then suppresses the
    // change event when the user retypes the pre-reset value. See issue #1004.
    const [quantityInput, setQuantityInput] = useState<string>(
        String(defaultQuantity),
    );
    const quantity = useMemo(() => {
        const parsed = parseInt(quantityInput, 10);
        return Number.isNaN(parsed) || parsed < 1 ? defaultQuantity : parsed;
    }, [quantityInput]);
    const [section, setSection] = useState<string>();
    const [name, setName] = useState<string>("");
    const [year, setYear] = useState<string>("");
    const [drillPrefix, setDrillPrefix] = useState<string>(defaultDrillPrefix);
    const [drillOrder, setDrillOrder] = useState<number>(defaultDrillOrder);
    // The drill number the person typed, which automatic numbering leaves alone. Undefined until
    // they type one, and again once they empty it or start another prefix or section. One out of
    // range is kept too, so `validateDrillOrder` goes on refusing it
    const typedDrillOrder = useRef<number | undefined>(undefined);
    const [notes, setNotes] = useState<string>("");
    const [locked, setLocked] = useState<boolean>(false);
    const [sectionError, setSectionError] = useState<string>("");
    const [drillPrefixError, setDrillPrefixError] = useState<string>("");
    const [drillPrefixTouched, setDrillPrefixTouched] =
        useState<boolean>(false);
    const [drillOrderError, setDrillOrderError] = useState<string>("");
    const queryClient = useQueryClient();
    // Items too: a performer can't take a prop's drill number
    const { data: dbMarchers, isSuccess: dbMarchersLoaded } = useQuery({
        ...allMarcherRowsQueryOptions(),
        enabled: !existingMarchers && !wizardMode,
    });
    const marchers = existingMarchers ?? dbMarchers;
    const createMarchersMutation = useMutation(
        createMarchersMutationOptions(queryClient),
    );
    const updateMarchers = useMutation(
        updateMarchersMutationOptions(queryClient),
    ).mutate;
    const [submitIsDisabled, setSubmitIsDisabled] = useState<boolean>(true);
    const [addMethod, setAddMethod] =
        useState<MarcherAddMethod>(initialAddMethod);
    const formRef = useRef<HTMLFormElement>(null);
    const { setContent } = useSidebarModalStore();

    // Fetch existing marcher in edit mode
    const { data: existingMarcher } = useQuery({
        ...marcherQueryByIdOptions(marcherIdToEdit ?? -1),
        enabled: marcherIdToEdit !== undefined,
    });
    const isEditMode = marcherIdToEdit !== undefined;
    const isEditReady = !isEditMode || !!existingMarcher;

    const { t } = useTranslate();

    useEffect(() => {
        setSection(defaultSection());
    }, []);

    const resetForm = (preserveSection = false) => {
        setQuantityInput(String(defaultQuantity));
        if (!preserveSection) {
            setSection(defaultSection());
            setDrillPrefix(defaultDrillPrefix);
            setDrillPrefixTouched(false);
        }
        setName("");
        setYear("");
        setDrillOrder(defaultDrillOrder);
        typedDrillOrder.current = undefined;
        setNotes("");
        setSectionError("");
        setDrillPrefixError("");
        setDrillOrderError("");

        if (formRef.current) formRef.current.reset();
    };

    const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
        if (!skipSidebarContent) {
            setContent(<MarcherListContents />, "marchers");
        }
        event.preventDefault();
        const existingDrillOrders = new Set<number>(
            (marchers || [])
                .filter(
                    (marcher: Marcher) => marcher.drill_prefix === drillPrefix,
                )
                .map((marcher: Marcher) => marcher.drill_order),
        );

        // if (!drillOrderError && section && drillPrefix && drillOrder && quantity) {
        if (!submitIsDisabled && isEditReady) {
            if (isEditMode && existingMarcher) {
                const edited = {
                    section: section || "Other",
                    // An empty field is stored as null
                    name: name || null,
                    year: year || null,
                    drill_prefix: drillPrefix,
                    drill_order: drillOrder,
                    notes: notes || null,
                    locked,
                };
                // Only what changed, so saving a name never undoes a lock made on the field or by
                // an agent since the form opened. Nothing changed is no edit: it would add an undo
                // step and lose Redo
                const changed: Partial<typeof edited> = Object.fromEntries(
                    Object.entries(edited).filter(
                        ([key, value]) =>
                            (value || null) !==
                            (existingMarcher[key as keyof typeof edited] ||
                                null),
                    ),
                );
                if (Object.keys(changed).length > 0)
                    updateMarchers([{ id: existingMarcher.id, ...changed }]);
            } else if (!isEditMode) {
                const newMarchers: NewMarcherArgs[] = nextDrillNumbers(
                    existingDrillOrders,
                    drillOrder,
                    quantity,
                ).map((drill_order) => ({
                    section: section || "Other",
                    drill_prefix: drillPrefix,
                    drill_order,
                }));
                if (onMarchersCreate) {
                    onMarchersCreate(newMarchers);
                } else if (!wizardMode) {
                    createMarchersMutation.mutate(newMarchers);
                }
            }
        }
        resetForm(wizardMode);
    };

    const handleSectionChange = (value: string) => {
        // The Select reports "" when its section is set before its options are there, as when a
        // marcher already loaded is opened: nobody chose anything
        if (!value) return;
        const selectedSectionObject = getSectionObjectByName(value);
        if (selectedSectionObject) {
            const prevSection = section;
            setSection(selectedSectionObject.name);
            setDrillPrefix(selectedSectionObject.prefix);
            if (prevSection !== selectedSectionObject.name) {
                // Need to reset order number if section was changed
                typedDrillOrder.current = undefined;
                resetDrillOrder();
            }
            setSectionError("");
        } else {
            console.error("Section not found");
            setSection(defaultSection());
            setSectionError(t("marchers.sectionError.chooseSection"));
        }
    };

    const handlePrefixChange = (event: React.ChangeEvent<HTMLInputElement>) => {
        setDrillPrefix(event.target.value);
        typedDrillOrder.current = undefined;
        setDrillPrefixTouched(true);
    };

    const handleOrderChange = (event: React.ChangeEvent<HTMLInputElement>) => {
        // Not `parseInt`, which reads 1.5 and 1e5 as 1. NaN while the field is empty
        const drillOrder = event.target.valueAsNumber;
        setDrillOrder(drillOrder);
        typedDrillOrder.current = Number.isNaN(drillOrder)
            ? undefined
            : drillOrder;
        validateDrillOrder(drillOrder);
    };

    const validateDrillOrder = useCallback(
        (drillOrder: number) => {
            // A number the marcher already has stands: a CSV import can give a higher one
            if (
                !Number.isNaN(drillOrder) &&
                !isDrillNumberInRange(drillOrder) &&
                drillOrder !== existingMarcher?.drill_order
            ) {
                setDrillOrderError(t("marchers.drillOrderError.range"));
            }
            // Shared with `edit_marchers`; a new marcher (no id yet) is checked against everyone
            else if (
                drillNumberClashes(marchers || [], [
                    {
                        id: marcherIdToEdit ?? -1,
                        drill_prefix: drillPrefix,
                        drill_order: drillOrder,
                    },
                ]).length > 0
            ) {
                setDrillOrderError(t("marchers.drillOrderError.exists"));
            } else {
                setDrillOrderError("");
            }
        },
        [marchers, marcherIdToEdit, existingMarcher, drillPrefix, t],
    );

    const handleQuantityChange = (
        event: React.ChangeEvent<HTMLInputElement>,
    ) => {
        setQuantityInput(event.target.value);
    };

    const resetDrillOrder = useCallback(() => {
        if (typedDrillOrder.current !== undefined)
            return typedDrillOrder.current;

        if (existingMarcher && existingMarcher.section === section) {
            setDrillOrder(existingMarcher.drill_order);
            return existingMarcher.drill_order;
        }

        const newDrillOrder = lowestUnusedDrillNumber(
            new Set(
                (marchers || [])
                    .filter(
                        (marcher: Marcher) =>
                            marcher.drill_prefix === drillPrefix,
                    )
                    .map((marcher: Marcher) => marcher.drill_order),
            ),
        );
        setDrillOrder(newDrillOrder);
        return newDrillOrder;
    }, [existingMarcher, section, marchers, drillPrefix]);

    const handleCsvImport = (rows: NewMarcherArgs[]) => {
        if (onMarchersCreate) {
            onMarchersCreate(rows);
            return;
        }
        if (wizardMode) return;
        createMarchersMutation.mutate(rows, {
            onSuccess: () => {
                if (!skipSidebarContent) {
                    setContent(<MarcherListContents />, "marchers");
                }
            },
        });
    };

    function makeButtonString(quantity: number, section: string | undefined) {
        if (isEditMode) {
            return t("marchers.updateButton");
        }

        return t("marchers.createButtonWithSection", {
            quantity,
            section,
        });
    }

    // A marcher opened for editing, or changed since, has its own number. Above the numbering
    // effects so they don't run with the old typed one; `openMarcherEditor` reuses the Add form
    useEffect(() => {
        typedDrillOrder.current = undefined;
    }, [existingMarcher]);

    useEffect(() => {
        resetDrillOrder();
        if (drillPrefix && drillPrefix.length > 0) {
            setDrillPrefixError("");
        } else if (drillPrefixTouched) {
            setDrillPrefixError(t("formField.valueMissing"));
        }
    }, [drillPrefix, drillPrefixTouched, resetDrillOrder, t]);

    useEffect(() => {
        validateDrillOrder(resetDrillOrder());
    }, [quantity, validateDrillOrder, resetDrillOrder]);

    // Set state based on existing marcher in edit mode
    useEffect(() => {
        if (existingMarcher) {
            setSection(existingMarcher.section);
            setName(existingMarcher.name || "");
            setYear(existingMarcher.year || "");
            setDrillPrefix(existingMarcher.drill_prefix);
            setDrillOrder(existingMarcher.drill_order);
            setNotes(existingMarcher.notes || "");
            setLocked(existingMarcher.locked);
        }
    }, [existingMarcher]);

    useEffect(() => {
        setSubmitIsDisabled(
            section === undefined ||
                !drillPrefix ||
                drillOrder === undefined ||
                sectionError !== "" ||
                drillPrefixError !== "" ||
                drillOrderError !== "",
        );
    }, [
        section,
        drillPrefix,
        drillOrder,
        sectionError,
        drillPrefixError,
        drillOrderError,
        t,
    ]);

    const showCsvImport = !isEditMode && addMethod === "csv";
    const waitingForMarchers =
        !wizardMode && existingMarchers == null && !dbMarchersLoaded;

    const manualForm = (
        <Form.Root
            onSubmit={handleSubmit}
            id="marcherForm"
            ref={formRef}
            className="flex h-full flex-col gap-16"
        >
            <div className="flex flex-col gap-16">
                {!isEditMode && (
                    <FormField label={t("marchers.quantity")}>
                        <Input
                            type="number"
                            value={quantityInput}
                            onChange={handleQuantityChange}
                            step={1}
                            min={1}
                            max={100}
                        />
                    </FormField>
                )}
                <FormField label={t("marchers.section")}>
                    <Select
                        value={section}
                        onValueChange={handleSectionChange}
                        required
                    >
                        <SelectTriggerButton
                            label={
                                section
                                    ? getTranslatedSectionName(section, t)
                                    : t("marchers.section")
                            }
                        />
                        <SelectContent>
                            {Object.values(SECTIONS).map((section) => {
                                return (
                                    <SelectItem
                                        key={section.name}
                                        value={section.name}
                                    >
                                        {getTranslatedSectionName(
                                            section.name,
                                            t,
                                        )}
                                    </SelectItem>
                                );
                            })}
                        </SelectContent>
                    </Select>
                </FormField>
                {isEditMode && existingMarcher && (
                    <>
                        <FormField label={t("marchers.name")}>
                            <Input
                                type="text"
                                placeholder="-"
                                aria-label={t("marchers.nameInput")}
                                title={t("marchers.nameInput")}
                                onChange={(event) =>
                                    setName(event.target.value)
                                }
                                value={name}
                            />
                        </FormField>
                        <FormField label={t("marchers.year")}>
                            <Input
                                type="text"
                                placeholder="-"
                                aria-label={t("marchers.yearInput")}
                                title={t("marchers.yearInput")}
                                onChange={(event) =>
                                    setYear(event.target.value)
                                }
                                value={year}
                            />
                        </FormField>
                    </>
                )}
                <FormField label={t("marchers.drillPrefix")}>
                    <Input
                        type="text"
                        placeholder="-"
                        onChange={handlePrefixChange}
                        value={drillPrefix}
                        // Not `required`: FormField would say it's missing a second time
                        aria-required
                        maxLength={3}
                        {...errorProps("drill-prefix-error", drillPrefixError)}
                    />
                </FormField>
                <FieldError
                    id="drill-prefix-error"
                    message={drillPrefixError}
                />
                <FormField label={t("marchers.drillOrder")}>
                    <Input
                        type="number"
                        placeholder="-"
                        onChange={handleOrderChange}
                        value={drillOrder}
                        required
                        maxLength={3}
                        {...errorProps("drill-order-error", drillOrderError)}
                    />
                </FormField>
                <FieldError id="drill-order-error" message={drillOrderError} />
                {isEditMode && existingMarcher && (
                    <FormField label={t("marchers.notes")}>
                        <TextArea
                            className="max-w-[60%]"
                            rows={5}
                            placeholder={t("marchers.notesPlaceholder")}
                            aria-label={t("marchers.notesInput")}
                            title={t("marchers.notesInput")}
                            onChange={(event) => setNotes(event.target.value)}
                            value={notes}
                        />
                    </FormField>
                )}
                {isEditMode && existingMarcher && (
                    <label className="text-body flex items-center justify-between gap-12 px-12">
                        <span className="flex flex-col gap-2">
                            <span className="text-text/80 flex items-center gap-4">
                                <LockSimpleIcon size={12} aria-hidden />
                                <T keyName="props.lockLabel" />
                            </span>
                            <span className="text-text/50">
                                <T keyName="props.lockHint" />
                            </span>
                        </span>
                        <Switch
                            aria-label={t("props.lockLabel")}
                            checked={locked}
                            onCheckedChange={setLocked}
                        />
                    </label>
                )}
            </div>

            <div className="flex flex-col gap-8">
                <Button
                    type="submit"
                    className="w-full"
                    data-testid="create-marcher-button"
                    disabled={submitIsDisabled || disabledProp || !isEditReady}
                >
                    {makeButtonString(
                        quantity,
                        getTranslatedSectionName(section || "Other", t),
                    )}
                </Button>
            </div>
        </Form.Root>
    );

    if (isEditMode) {
        return <div className="flex h-full flex-col gap-16">{manualForm}</div>;
    }

    return (
        <Tabs
            value={showCsvImport ? "csv" : "manual"}
            onValueChange={(value) => setAddMethod(value as MarcherAddMethod)}
            className="h-full gap-16"
        >
            <TabsList>
                <TabItem value="manual">
                    <T keyName="marchers.addMethod.manual" />
                </TabItem>
                <TabItem value="csv">
                    <span className="flex items-center gap-6">
                        <FileCsvIcon size={18} />
                        <T keyName="marchers.csv.title" />
                    </span>
                </TabItem>
            </TabsList>
            <TabContent value="manual" className="flex-1" tabIndex={-1}>
                {manualForm}
            </TabContent>
            <TabContent value="csv" className="flex-1" tabIndex={-1}>
                <MarcherCsvImportForm
                    existing={marchers ?? []}
                    importDisabled={
                        disabledProp ||
                        waitingForMarchers ||
                        createMarchersMutation.isPending
                    }
                    resetAfterImport={onMarchersCreate != null}
                    showInfoNote={!hideInfoNote}
                    onImport={handleCsvImport}
                />
            </TabContent>
        </Tabs>
    );
};

export default MarcherForm;
