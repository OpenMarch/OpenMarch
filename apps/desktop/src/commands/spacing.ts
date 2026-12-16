/**
 * Drill's "N-to-5" spacing in the words a spacing parameter's description ends with. Agents'
 * models read "4-to-5" as 4 steps; it is a step N of which cover 5 yards, so 2 of the field's
 * 8-to-5 steps. The server's instructions say it in full (`SERVER_INSTRUCTIONS`); each spacing
 * parameter carries this short form so the tool's own schema says it too.
 */
export const N_TO_5_HINT =
    'Drill\'s "N-to-5" spacing is 8 ÷ N of these steps on an 8-to-5 field: 4-to-5 is 2, 6-to-5 is 1⅓.';
