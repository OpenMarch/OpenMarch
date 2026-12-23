import { useMemo } from "react";
import { T } from "@tolgee/react";
import CastMappingTable from "@/drillImport/CastMappingTable";
import {
    castGroups,
    castIsSettled,
    type CastPicks,
} from "@/drillImport/castMapping";
import type { DrillImportData } from "../../newShowTypes";

interface SectionsStepProps {
    drill: DrillImportData;
    onChange: (picks: CastPicks) => void;
}

/** The new show's Sections step, for an imported drill: which section each label becomes. */
export default function SectionsStep({ drill, onChange }: SectionsStepProps) {
    const groups = useMemo(() => castGroups(drill.show), [drill.show]);
    const picks = drill.castPicks ?? {};
    return (
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-12">
            {!castIsSettled(groups, picks) && (
                <p className="text-sub text-text" role="status">
                    <T keyName="drillImport.cast.unsettled" />
                </p>
            )}
            <CastMappingTable
                groups={groups}
                picks={picks}
                onChange={onChange}
            />
        </div>
    );
}
