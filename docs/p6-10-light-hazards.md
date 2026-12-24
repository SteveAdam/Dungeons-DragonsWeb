# P6-10: light, vision and environmental hazards

## Rules (from the SRD 5.2.1 PDF)

- **Light:**
  - Bright Light lets a creature see normally.
  - Dim Light makes an area Lightly Obscured: Disadvantage on Wisdom (Perception) checks that rely on sight.
  - Darkness makes an area Heavily Obscured: a creature is Blinded when it tries to see something there.
- **Light sources:** each has a Bright Light radius, then Dim Light for an additional distance. Torch 20 + 20 ft., Lamp 15 + 30, Hooded Lantern 30 + 30, Candle 5 + 5 (`LIGHT_PRESETS`).
- **Senses:**
  - Darkvision, within range, sees Dim Light as Bright and Darkness as Dim.
  - Blindsight sees anything within range that isn't behind Total Cover.
  - Truesight sees in normal and magical Darkness.
  - Tremorsense is not a form of sight.
- **Unseen attackers and targets:** a target the attacker can't see gives the attack Disadvantage. An attacker the target can't see gets Advantage.
- **Falling:** 1d6 Bludgeoning damage per 10 feet fallen, at most 20d6, and the creature lands Prone unless it takes no damage. Falling into water or another liquid: a DC 15 Strength (Athletics) or Dexterity (Acrobatics) check, as a Reaction, halves the damage.
- **Suffocation:** a creature holds its breath for 1 + its Constitution modifier minutes (at least 30 seconds). After that it gains 1 Exhaustion level at the end of each of its turns.
- **Extreme cold** (0 °F or lower): a DC 10 Constitution save each hour, or 1 Exhaustion. Cold resistance or immunity succeeds automatically.
- **Extreme heat** (100 °F or higher, without drinkable water): a Constitution save each hour, DC 5 and +1 each hour after the first, or 1 Exhaustion. Medium or Heavy armour gives Disadvantage on the save. Fire resistance or immunity succeeds automatically.
- **Dehydration:** drinking less than half the water needed in a day gives 1 Exhaustion. Gallons needed a day by size: Tiny 1/4, Small 1, Medium 1, Large 4, Huge 16, Gargantuan 64.
- **Malnutrition:** eating less than half the food needed (the same numbers, in pounds) means a DC 10 Constitution save, or 1 Exhaustion. Five days in a row without food gives 1 Exhaustion automatically, and 1 more each day after.
- **Exhaustion:** a creature dies at level 6.
- **App defaults:**
  - Ambient light set to "follow the clock": dawn (05:00–07:00) is Dim, day (07:00–19:00) Bright, dusk (19:00–21:00) Dim, and night Darkness. The SRD names no hours.
  - A new map's ambient light is Bright.
  - Freezing weather or a blizzard suggests extreme cold, and scorching weather suggests extreme heat. The weather bands have no degrees.
  - Days 1–4 without food have no effect beyond the daily save, because the SRD is silent on them.
  - A hazard can't be applied to a character in an active combat, because combat keeps its own hit points.

## Engine (`packages/rules-engine/src`)

- **`vision.ts`:** `ambientAt`, `partOfDay`, `lightLevelAt(point, sources, ambient, ftPerUnit)`, `obscurementOf`, `lightAsSeen` and `canSee({ senses, distanceFt, light, area })` → `{ sees, blockedBy, by }`.
- **`senses.ts`:** the `Senses` and `Sight` types, `parseSenses` (reads monster senses and species traits), `sensesText` and the two attack reasons. It is separate from `vision.ts` so the attack and creation code in the app's first download doesn't carry the light rules.
- **`hazards.ts`:** `fallPlan`/`fallOutcome`, `suffocation`, `extremeCold`, `extremeHeat`, `dehydration`, `malnutrition`, `addExhaustion`, `wearsMediumOrHeavy`, `WATER_NEEDS` and `FOOD_NEEDS`.
- **`combat/attack.ts`:** `AttackInput.vision` (`attackerSees`, `targetSees`) adds "You cannot see the target in darkness" (Disadvantage) or "The target cannot see you in darkness" (Advantage) to `mode.reasons`.
- **`creation.ts`:** new characters get `sheet.senses` from their species traits (`speciesSenses`).

## Database (`0051_light_hazards.sql`)

- **`maps.ambient_light`:** 'bright', 'dim', 'dark' or 'auto'; the default is 'bright'.
- **`map_lights`:** a position in image pixels, `bright_ft`, `dim_ft`, a label and a colour name.
  - A guard trigger takes `campaign_id` from the map and allows at most 200 lights per map.
  - Anyone who can see the map reads its lights; only the DM writes them.
- **`hazard_log`:** append-only, and can't be truncated. The DM and the character's owner read it.
- **`apply_hazard`:** service role only. It checks that the actor is the campaign's DM and refuses a character in an active combat. It then:
  - takes damage off temporary hit points first;
  - applies massive damage and Exhaustion 6 as death;
  - adds only Prone, plus Unconscious when hit points drop to 0;
  - writes a log row.
- **pgTAP:** T114 (plan 1654). Six "(P6-10)" mutations.

## Functions

- **combat:** loads the map's ambient light and lights. When the ambient light isn't Bright or the map has lights, it measures the light at each creature's centre, reads each side's senses (monster senses, or the sheet with an SRD species fallback) and passes `vision` to the attack. The tooltip and odds popup show the reasons with no client change.
- **roll:** a new action, `hazard { campaignId, hazard, targets[{ characterId, exhaustion, halved }], heightFt, intoLiquid, note }`. Only the DM may call it. Fall dice are rolled on the server, and the action calls `apply_hazard` for each target.

## Screens

- **Map, DM:**
  - The "Light" tool sets the ambient light ("Where no light reaches") and draws a light from a preset or a custom radius and colour.
  - Clicking the map places the light. Each listed light can be changed or put out.
  - Everyone sees the shade, and "Light on this map" says it in words.
- **Combat board:** the same shade (`LightShade`) and description.
- **Hub, DM:** a "Hazards" section, loaded only when opened.
  - The DM picks a hazard and the characters and sees each outcome.
  - "Ask for the save" sends check requests (P4-6), with Disadvantage where armour gives it.
  - The DM then applies the damage, or Exhaustion to those who failed. The results and the "Recent hazards" log follow.
- **Weather cards (hub, DM; journey day report):** "Suggested hazard: …" links to `/campaigns/<id>?hazard=cold#hazards`, which opens the panel with that hazard chosen.

## Tests

- Engine: `vision.test.ts`, `hazards.test.ts`, plus the attack and creation tests.
- Functions: combat (darkness, a torch, Bright Light) and roll (4 hazard tests).
- Web: `data/light.test.ts`, `data/hazards.test.ts`, `components/light/light.test.tsx`, `components/hazards/hazards.test.tsx` and the P6-10 tests in `MapViewPage.test.tsx`.
- e2e: `e2e/tests/light-hazards.spec.ts`. The DM darkens a map and places a torch, then applies a 30-foot fall, which the server rolls, applies and logs. In the fight, the human attacking in the dark has Disadvantage with the reason on the tooltip; the elf with Darkvision doesn't.

## Deploying

1. `db:push` (0051).
2. Deploy the `roll` and `combat` functions.
