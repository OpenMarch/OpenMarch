# Crew minimums from a prop's weight and how it moves

Research for wayfinder ticket `13-crew-minimums` (3D customization map).
Question: how many people do real crews use to move props of a given weight and
movement mode, and is there a defensible rule that could flag an under-crewed
**Prop**? What inputs would a prop need? Flags only, never blocks (see the
placement model, ticket 07: checks are quiet notes).

Date: 2026-10-11. Worked numbers come from
the formulas below, computed by hand-run script (not shipped code).

## TL;DR

- **No primary source gives crew sizes for band or guard props.** Neither the
  Bands of America (BOA) 2026 handbook nor any public WGI material sets a weight-per-person or
  crew-size rule. BOA regulates _who_ may move props (students only during the
  show, adults only during set-up and tear-down) and _time_ (4 min in, 2 min out), not how many
  people. Real crew sizes are word-of-mouth (for example, "approximately 20 parents" for nine sets
  of 8-ft platforms at one high school).
- **Pushing and pulling is where the evidence is.** The Snook & Ciriello (1991)
  psychophysical tables, the basis of the Liberty Mutual tables, give
  per-person push/pull force limits by distance, frequency and hand height.
  Garg et al. (2014, NIOSH) re-checked them and still endorse them, and give
  regression equations. The usual design target is the force **acceptable to
  75% of adult women**.
- **The weak link is the surface coefficient.** Rolling resistance on gym
  floors and vinyl is well measured (μ ≈ 0.01–0.035). On grass it is only
  measured for big pneumatic tyres (μ ≈ 0.05–0.12). For small hard casters on
  grass or synthetic turf I found **no measurement**, so any default is a guess.
- **Teenagers are not covered by any of these sources.** Every one of them
  describes adult workers. Using the adult-female-75% values for a mixed teenage
  crew is a reasonable conservative proxy, not a validated number.
- **Candidate rule (owner decides):** demand = surface μ × (prop mass + riders)
  plus a start/stop term from the prop's speed on the page. Capacity per crew member = the female-75%
  Snook force for that page's push distance. Team efficiency = 0.8. Flag when
  the assigned **Crew** count is below the estimate. Carried props use a
  separate per-person lift limit of about 12 kg, with HSE's team factors.

## 1. What the rulebooks say (and don't)

**Bands of America, 2026 Official Procedures and Adjudication Handbook**
([PDF](https://marching.musicforall.org/wp-content/uploads/sites/5/2026/05/2026-BOA.Rulebook-FINAL.pdf)):

- 19.01 / 20.02: a band gets **4 minutes** to set up and warm up, and "the placement of any
  staging/props or equipment must take place during this time."
- 19.05(e): "Bands (including Students and adults), equipment, and props will
  have **two minutes to clear the field**."
- 19.05 / 21.05: adults may set up and remove equipment before and after the show. "During the
  Performance, adults, including those assisting in setting up props or
  equipment, must be clear of the Performance Field." Non-performing students and alternates
  "may not move across boundaries to retrieve or hand off instruments or
  equipment." Penalties are 0.1 for an adult inadvertently on the field and 0.5 for an adult contributing to the performance.
- 23.1: safety rules for structures. Maximum height is 12 ft (25 ft for air-filled soft props).
  Above 6 ft a performer needs railing, harness or padding, and must
  "actively use the appropriate safety railing or harness the entire time the
  prop/structure is in motion." "Designated students or parents MUST stay with
  their props" while in the flow.
- There is **no weight-per-person rule and no crew-size rule.**

Three consequences for OpenMarch:

1. Props moved _during the show_ must be moved by performers. That is exactly
   the **Crew** concept from ticket 07.
2. Props moved during the set-up and tear-down windows can be moved by parent crews, who are "people not in
   the show".
3. Performers riding a moving prop add to the load. The rule needs a riders
   input.

**WGI (winter guard):** the Color Guard Adjudication Manual and Rulebook is not
publicly available. Public reporting covers only a proposal for an oversized-prop
walkthrough process and black-tarp seam markings
([FloMarching, 2019 changes](https://www.flomarching.com/articles/6204800-rule-policy-changes-coming-to-wgi-in-2019)).
A widely repeated claim that props "must fit through a standard double door"
could not be traced to a primary WGI source. WGUK, the UK body, has public rules on timing and clearing the arena but
none on prop crews
([WGUK Rules 2026](https://wguk.org.uk/wp-content/uploads/2025/12/WGUK-Rules-Regs-26.pdf)).
_Uncertain: whether WGI has any crew or weight rule. Ask a WGI-competing
director, or read the current manual._

**What practice looks like (anecdotal, low trust):**

- Newtown HS (CT): "approximately 20 parents" handle "nine sets of 8-foot,
  fully functional steps and platforms" plus the guard truck
  ([Newtown Bee, 2018](https://www.newtownbee.com/11022018/nhs-marching-band-guard-and-its-pit-crew-are-preparing-for-a-november-3-c/)).
- Prop-building guides say two people work best for a half-round stage, one to push and one to aim
  ([Instructables](https://www.instructables.com/Marching-Band-Field-Prop/)).
  That points to a _control_ minimum separate from force: someone steers.
- Front-ensemble instruments are typically pushed by their own player. Example
  masses from Yamaha spec sheets:
  [YM-2400](https://usa.yamaha.com/products/musical_instruments/percussion/marimbas/ym-2400/specs.html)
  134.5 lb (61 kg);
  [YMRD-2400](https://usa.yamaha.com/products/musical_instruments/percussion/marimbas/ymrd-2400/specs.html)
  is the same mass with "oversized 6-inch casters";
  [YM-5104A](https://usa.yamaha.com/products/musical_instruments/percussion/marimbas/ym-5104a/specs.html)
  218 lb (99 kg).

## 2. Push/pull force limits (the defensible part)

**Snook & Ciriello (1991), Liberty Mutual tables.** These give maximum acceptable
initial force (to start the load moving) and sustained force (to keep it moving)
for pushing and pulling, by hand height, distance (2.1–61 m) and frequency
(one push every 6 s to one every 8 h). The design convention is
"75% acceptable for women"
([ErgoPlus/Bernard guide](https://ergo-plus.com/wp-content/uploads/Snook.pdf)).
The Liberty Mutual tables themselves
([PDF](https://www.gorbel.com/resources/blog/LibertyMutualTables%20manual%20materials%20handling%20guidelines.pdf))
tell you to measure "the initial force … needed to start the object moving" and
to "enter the highest value particularly when floor or wheel conditions are
poor".

**Garg, Waters, Kapellusch & Karwowski (2014)**, "Psychophysical basis for
maximum pushing and pulling forces: A review and recommendations", Int J Ind
Ergon 44(2):281–291 (NIOSH author manuscript,
[PMC4672999](https://pmc.ncbi.nlm.nih.gov/articles/PMC4672999/)):

- Conclusion: "the 1991 guidelines from Snook and Ciriello for pushing and
  pulling forces are still valid". For women there was "practically no change" in later studies.
- The paper gives regressions for the force acceptable to 75% of each sex. F is in kg-force, E is exertions per
  minute, D is distance in m and H is handle height in cm. Valid for
  D 2.1–61 m and H 57–135 cm (female). Female push:
  - Initial: `F = 7.360 − 1.405·ln E − 0.0947·(ln E)² − 2.031·ln D + 0.287·H − 0.00129·H²`
  - Sustained: `F = 9.519 − 1.382·ln E·D^−0.215 − 1.873·ln D + 0.0867·H − 0.000389·H²`
  - The PMC text has extraction glitches ("1:405"). I checked the formulas against the
    Liberty Mutual table at 35 in hands (89 cm), one push per 5 min. Sustained:
    equation 10.3 kgf vs table 75% ≈ 23 lb (10.4 kgf) at 50 ft; these agree.
    Initial: equation 19.2 kgf at 50 ft vs table 75% ≈ 52 lb (23.6 kgf), so
    the equation is about 19% lower (the cautious side). That table gives one
    initial force for all distances, which the equation matches only at its
    shortest (23.2 kgf at 2.1 m).
    _Verify against the journal PDF before shipping._

Female 75% per-person push capacity (kgf) at 89 cm hands, computed from the equations:

| Frequency             | 2.1 m | 7.6 m | 15.2 m | 30.5 m | 45.7 m | 61 m |
| --------------------- | ----- | ----- | ------ | ------ | ------ | ---- |
| 1 / 5 min, initial    | 23.2  | 20.6  | 19.2   | 17.8   | 16.9   | 16.4 |
| 1 / 5 min, sustained  | 14.7  | 11.8  | 10.3   | 8.8    | 8.0    | 7.4  |
| 1 / 30 min, initial   | 24.9  | 22.2  | 20.8   | 19.4   | 18.6   | 18.0 |
| 1 / 30 min, sustained | 16.8  | 13.4  | 11.7   | 10.0   | 9.1    | 8.4  |

A move across half the field (45 m) leaves an adult woman about **8 kgf
sustained and about 17 kgf to start or stop**.

**UK HSE screening figures**
([HSE push/pull assessment](https://www.hse.gov.uk/msd/pushpull/assessment.htm)):
starting or stopping, 20 kg (about 200 N) for men and 15 kg (about 150 N) for women.
Keeping a load in motion, 10 kg (about 100 N) for men and 7 kg (about 70 N) for women. "The force required will
increase if the conditions are not perfect", and soft or uneven floors need more force. HSE also warns:
"The guideline figures should not be regarded as weight limits or approved
figures". The women's sustained figure, 7 kgf, sits close to the Snook value at
45–61 m. That makes it a simpler single-number fallback.

## 3. Rolling resistance by surface (the weak part)

Rolling force ≈ μ × load. μ depends on the wheel _and_ the surface.

| Surface / wheel                                        | μ                        | Source & trust                                                                                                                      |
| ------------------------------------------------------ | ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| Smooth floor / concrete, pneumatic wheelchair wheel    | 0.008–0.009              | RESNA 2018, Dickey et al. ([html](https://resna.org/sites/default/files/conference/2018/wheelchair_seating/Dickey.html)), medium    |
| Smooth floor / concrete, non-pneumatic                 | 0.015–0.020              | same, medium                                                                                                                        |
| Carpet, pneumatic / non-pneumatic                      | 0.014 / 0.020            | same, medium                                                                                                                        |
| Small trolley, non-pneumatic, ceramic tile             | ≈ 0.035                  | MATEC 2019 trolley test ([pdf](https://www.matec-conferences.org/articles/matecconf/pdf/2019/03/matecconf_mms18_01005.pdf)), medium |
| Carpet vs linoleum / tile                              | 2–5× / 3×                | Ott & Pearlman 2021 review ([PMC7863146](https://pmc.ncbi.nlm.nih.gov/articles/PMC7863146/)), high                                  |
| Short / long grass, 22–25 in ATV pneumatic tyres       | 0.05–0.12                | Petterson & Gooch, DESIGN 2020 ([doi:10.1017/dsd.2020.75](https://doi.org/10.1017/dsd.2020.75)), high for big tyres                 |
| Small (3–6 in) hard casters on grass or synthetic turf | **no measurement found** | estimate 0.15–0.25 (assumption)                                                                                                     |

Other findings:

- Smaller casters have higher μ. A 4 in caster had 16% more resistance than 5–6 in casters, and caster
  models can differ by up to 2×. Pneumatic tyres need about 25% of the force of
  solid tyres in one study (Ott & Pearlman review).
- Grass raised forces and torques in the Koontz et al. (2005) wheelchair start-up study. On carpet,
  start-up forces were 1.8–3.5× the steady push on smooth concrete (review
  table). _There is no turf-specific number._
- Synthetic turf with rubber or sand infill is untested in anything I found.

_Uncertain:_ the turf μ for typical prop casters is the single biggest error
source in the rule. One spring-scale measurement by a band (HSE's own method) beats any
default. The rule should let a prop or show override μ.

## 4. Lifting and carrying (carried props)

- **NIOSH Revised Lifting Equation:** RWL = 23 kg × HM × VM × DM × AM × FM × CM.
  The 23 kg constant is meant to be acceptable to 75% of women and 99% of men
  (Waters et al., Applications Manual, NIOSH 94-110). For a bulky prop held
  about 40 cm from the body (HM ≈ 0.63) with fair coupling (0.95) and other multipliers near
  0.9–1.0, RWL comes out around **11–12 kg per person.**
- **Iceland's labour authority (AOSH):** young people aged 15–18 may lift **up to 12 kg**, and ages 13–15 may lift 8–10 kg
  ([island.is](https://island.is/en/help/aosh/vinnuvernd/how-heavy-are-objects-permitted-to-be-for-young-people-to-lift)).
  This is the only teen-specific government figure I found, and it matches the NIOSH estimate.
- **Team handling (HSE L23, 3rd ed., 2004):** "the capability of a two-person
  team is two-thirds the sum of their individual capabilities". A three-person team is about half the sum
  (quoted via [HSE reachback](https://reachback.builtintelligence.com/2544/has-hse-published-any-guidelines-on-team-handling);
  primary text is in L23). Army lab data found team lift strength at about 80% of the sum,
  regardless of team size (secondary, via Network Rail). _Pushing as a team is unstudied._ 0.8 is a
  borrowed number.

## 5. Teenagers: what applies, what doesn't

- None of the push, pull or lift sources tested people under 18. Snook's subjects were "second-shift
  workers from a local industry", adults (Garg 2014).
- Adult-female-75% values are the usual conservative design target for mixed crews. Treat them as a
  **proxy** for high-school crews. Mid-teen boys are stronger than this. Middle-school
  and smaller students may be weaker. Neither claim has primary push/pull data
  behind it.
- Iceland's 12 kg teen lift limit gives a youth anchor for carried props only.
- Recommendation: use the female-75% capacity as the default. Expose a show-level
  "crew strength" factor (default 1.0, for example 0.8 for middle school) rather than claiming
  age-specific numbers.

## 6. Candidate rule (for the owner to decide)

**Inputs per prop** (Library or prop properties):

1. `mass_kg`, the prop's own mass.
2. `movement`: `wheeled | dragged | carried`.
3. `wheel`: `large_pneumatic | small_hard | none`, or a direct `mu` override.
4. `footprint` (already on the model), used for the control minimum.

**Inputs per page or show** (already known or derivable):

5. `surface`, a show setting: `field_turf | field_grass | gym_floor` (a gym floor includes a vinyl tarp).
6. `distance_m` and `speed_m_s`: the prop's path length and its length divided by the page duration.
7. `riders`, from Placement: the number of performers standing on the prop × 60 kg default.
8. `crew_count`, the size of the assigned **Crew**.

**Wheeled or dragged:**

```
load      = mass_kg + riders_kg
F_sustain = mu × load                                        // kgf
F_start   = max(k_start × mu × load,                         // breakaway, k_start = 2
                mu × load + load × speed² / (2 × d_stop × g)) // stop in d_stop = 1 m
cap_i, cap_s = Snook female-75% (E = 1/5 min, D = clamp(distance_m, 2.1, 61), H = 89 cm)
                × crew_strength
team(n)   = n × (n == 1 ? 1 : 0.8)
needed    = smallest n with team(n)·cap_i ≥ F_start and team(n)·cap_s ≥ F_sustain
needed    = max(needed, footprint_long_side > 2.4 m ? 2 : 1)   // someone steers
flag if crew_count < needed:  "Riser A: 2 crew, about 3 suggested on turf"
```

Default μ: `gym_floor` gives 0.02 for large pneumatic wheels and 0.03 for small hard casters. Field gives 0.10 for large
pneumatic wheels and 0.20 for small hard casters (assumed). For `dragged`, μ ≈ 0.5 as a placeholder with
no source behind it. It should prompt the user to measure.

**Carried:**

```
needed = smallest n with load ≤ 12 kg × n × teamLift(n) × crew_strength
teamLift(1)=1, (2)=2/3, (≥3)=1/2      // HSE L23; extrapolated past 3
```

Worked examples (wheeled, 1 push per 5 min, crew_strength 1.0):

| Prop                                                              | F_start kgf | F_sustain kgf | Suggested crew           |
| ----------------------------------------------------------------- | ----------- | ------------- | ------------------------ |
| Pit marimba, 61 kg, 6 in casters, gym floor (μ 0.03), 15 m        | 5           | 2             | 1                        |
| Same marimba on turf (μ 0.20, assumed)                            | 24          | 12            | 2                        |
| Riser 150 kg, large pneumatic, turf, 45 m at 1.4 m/s (about 32 s) | 31          | 15            | 3                        |
| Riser 150 kg + 2 riders, pneumatic, turf, 30 m                    | 54          | 27            | 4                        |
| Stage cart 260 kg, small hard casters, turf (μ 0.20), 30 m        | 104         | 52            | 8                        |
| Panel 40 kg, small casters, gym floor                             | 3           | 1             | 1 (2 if over 2.4 m long) |

These look plausible next to practice: one player per marimba indoors, a
helper outdoors, three to five students per loaded riser. That match is a sanity check, not validation.

**Caveats to state in the UI or docs:**

- This is an estimate built from adult ergonomics data. It is not a safety rating, and the note should say so.
- Turf μ for casters is unmeasured. A band's own spring-scale reading should
  override it. HSE and Liberty Mutual both say to measure.
- The rule ignores slope, crowned fields, wet turf, wind on tall panels (BOA
  recommends wind slits), tipping and caster swivel misalignment. Each of these raises force or risk.
- Parent crews during set-up and tear-down are outside the show model. The rule applies only to
  in-show **Crew** moves, which matches ticket 07's crew-less-move setting.
- Keep it a quiet note, per ticket 07.

## Open questions for the owner

1. Is a single default μ per surface and wheel class acceptable, or should the first version
   flag only when the user supplies a measured force? The second is safer but rarely used.
2. Should the control minimum (2 people when the long side is over 2.4 m) ship, given it has only anecdotal backing?
3. Should "dragged" (floor props unrolled, tarps pulled) be in scope? There is no data for it.
4. Is there appetite for a "measured push force" field on the prop, so the rule uses
   `F_start` and `F_sustain` directly and skips μ?
