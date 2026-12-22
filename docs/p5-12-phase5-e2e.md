# P5-12: the Phase 5 end-to-end test

One Playwright test, [`e2e/tests/phase5.spec.ts`](../e2e/tests/phase5.spec.ts), plays a whole fight. It uses the DM and
two players in real browsers: Aldric the fighter and Sera the wizard, both made through the creation wizard. Four more
players, Corin, Dalla, Edda and Fenn, play through the API with their own tokens. Each joins with the invite code
(`join_campaign`) and makes a level 1 fighter through the `create-character` function, as the wizard's last step
does. The test is tagged `@phase5-e2e`, and CI runs it as a part of its own (see below).

## Making outcomes certain, with no test switch

Nothing in the game knows it is being tested. The certainty comes from the fight itself:

| Need                                                                        | How                                                                                                                                                                                                  |
| --------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| An attack that hits                                                         | The Paper Wolves have armour class 1. Dalla and Edda have Strength 30 (`apply_effect`, a DM effect). Only a natural 1 misses, and the test checks `hit === (natural !== 1)` against the logged roll. |
| An attack that misses                                                       | The Iron Wolf has armour class 30. Aldric hits only on a natural 20: `hit === (natural === 20)`.                                                                                                     |
| A failed Strength save                                                      | The DM paralyses Paper Wolf 3 first. A paralysed creature fails Strength and Dexterity saves.                                                                                                        |
| Nothing dies early                                                          | Every monster has 300 hit points. The DM finishes them before the end.                                                                                                                               |
| A known order of turns                                                      | After checking the rolled order, the DM sets a fixed one with `reorder_initiative`, as the screen's reorder control does.                                                                            |
| Positions                                                                   | The DM's forced move (`move` with `forced: true`), square by square.                                                                                                                                 |
| Random rolls (death and Concentration saves, a monster's Constitution save) | The test checks that the state changed as the logged roll says it should, never a particular result.                                                                                                 |

The custom monsters are clones of the SRD wolf (from `srd_monsters`), with a different armour class and hit points.

## The steps

1. **Setup.** Six characters and five custom monsters: three Paper Wolves, an Iron Wolf and a hidden Lurker. Effects
   are applied, and Edda's sheet gets the Sap mastery. The DM builds the encounter in the builder ("The Party (6)", the
   library search, the Lurker's Hide switch) and starts it.
2. **Initiative.** Every combatant's Initiative equals its logged roll (`combat_log` joined to `rolls`), and the
   Lurker's roll is DM-only. Each neighbouring pair in the order is higher-first, or equal with the higher Dexterity
   score first. Both players' screens list the same ten in the same order, without the Lurker, and neither player's
   `get_combat_view` names it.
3. **Three rounds.**
   - **Long range:** Aldric, on his own screen, aims a javelin at the Iron Wolf 45 feet away. The tooltip says
     "long range (Disadvantage)", and the DM's log shows two d20s with the lower one kept.
   - **Dodge:** Sera takes the Dodge action.
   - **Opportunity Attack:** Corin steps out of Paper Wolf 1's reach. The answer names it, and the DM's screen asks
     "Corin left Paper Wolf 1's reach: an Opportunity Attack?".
   - **Cover:** Dalla throws past Fenn at Paper Wolf 2. The preview says half cover.
   - **Weapon Mastery:** Edda hits with her flail, and Sap marks Paper Wolf 3.
   - **Help:** Fenn takes the Help action against Paper Wolf 2.
   - **Grapple:** in round 2, the DM paralyses Paper Wolf 3 and Edda grapples it. It is Grappled, and both players'
     logs read "Edda grappled Paper Wolf 3."
4. **Spells.** The DM brings three monsters next to Sera, and she casts Thunderwave from her screen. For each target,
   `saved` holds exactly when its logged total reached the DC on screen, and a saved target takes half damage. On her
   next turn she casts Sleep, and the DM deals 2 damage. Her Concentration save must match its logged roll: kept
   exactly when the total is 10 or more, and Concentration is still held exactly when it was kept.
5. **Death saves.** Corin drops to 0 hit points and makes death saves on his turns. After each save, the state must be
   what the rules give for the logged d20: 20 brings him back up, 10 to 19 is a success, 2 to 9 a failure, 1 two
   failures. The test stops before a roll could kill him (after a second failure). Then the DM heals him.
6. **Undo.** The DM undoes the heal. The combat row (apart from its version) and every combatant row match the
   snapshot taken before the heal. Then he is healed again.
7. **End.** The DM finishes the monsters and ends the combat from the screen with XP for the Party. All six characters
   gain the same XP, with six `encounter` ledger rows. Every sheet's hit points equal the combatant's final hit points.
   Loot (30 GP) goes to the Party.
8. **Security.** In a second, smaller fight ("Ambush": three characters, a wolf, a hidden goblin, monster odds off), the
   players use their own tokens:
   - Acting out of turn is refused (403/409).
   - Acting or attacking for another character is refused (403).
   - `combatants`, `combatant_secrets`, `combat_log`, `combat_actions`, `combats` and the DM's monster stat blocks
     (`custom_content`) read empty for each player, while the DM reads rows.
   - `get_combat_view` has no hidden goblin and no monster hit points, armour class or resources.
   - With odds off, `preview_attack` gives no chance, `targetAc` or `needed`.
   - `apply_damage`, `undo_last`, `end_combat` and `set_hidden` are refused (403).
   - A replayed idempotency key returns the same result, with `replayed: true`, and the combat's version does not move.
   - A stale version returns 409 with the current version.
9. **Latency.** Both players open the Ambush. The DM logs 30 actions ("Signal 1" to "Signal 30", `log_action`). A
   `MutationObserver` in each player's page notes when each line first shows in the combat log, on the page's own
   clock. It measures from the moment the request leaves the test, over 60 deliveries, with p95 asserted under
   1,000 ms (`TARGET_P95_MS`). The numbers are printed and saved to `e2e/latency/phase5-latency.json`. If P4-1 (the
   realtime layer) is missing, the step says so and skips.

The whole test must finish within 12 minutes; it prints its time.

## A gap it closed: grapple and shove

The rules engine had Grapple and Shove since P5-3 (`unarmed.ts`), but the combat function had no action for them.
P5-12 adds `unarmed` (SRD 5.2.1, "Unarmed Strike"):

- **Who:** the current combatant's controller, as one attack of the Attack action. The target must be another
  combatant within 5 feet, and no more than one size larger.
- **Saving throw:** the target saves with Strength or Dexterity, whichever is better for it, against DC 8 + Strength
  modifier + Proficiency Bonus. A paralysed or stunned target fails automatically.
- **`option: 'grapple'`:** on a failed save, the target has the Grappled condition.
- **`option: 'shove'`:** with `shove: 'prone'` (the default), the target has the Prone condition. With `shove: 'push'`,
  it is moved 5 feet straight away, unless that square is taken (`blocked`).
- **Log:** the public log names who did what and the outcome. The DC, the ability and the total are in a DM-only
  `unarmed_detail` entry.
- **Answer:** the total appears only for the DM or a character target.
- **Screen:** the combat log reads, for example, "Edda grappled Paper Wolf 3." or "Wolf resisted Brin's shove."

The combat function must be redeployed for `unarmed` to reach the hosted project.

## CI

The e2e job's matrix has four parts:

- Shards 1, 2 and 3 run as before, with `--grep-invert @phase5-e2e`.
- A fourth part, `phase5`, runs only this test (`--grep @phase5-e2e`) against its own stack.

Each part uploads `e2e/latency/` as `e2e-latency-<part>` on every run, and its report as `e2e-report-<part>` on a
failure.

## Checking that it can fail

If a step-8 policy is weakened locally, the test fails at step 8. For example, this lets players read the secrets
table:

```sql
create policy "weakened" on public.combatant_secrets for select to authenticated using (true);
```

Step 8 then fails on `Aldric reads combatant_secrets?...: expected [] but received [...]`. Drop the policy afterwards.
