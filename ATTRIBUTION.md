# Attribution

This app bundles rules content from the System Reference Document 5.2.1. The SRD's licence asks for this statement,
word for word:

This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.

Where it is used: the equipment data in `packages/srd-data` (copied from the SRD's own tables, see
`packages/srd-data/source`), and the rules encoded in `packages/rules-engine` (conditions, travel and terrain,
equipment and coins). Every page of the app shows the statement in its footer.

Only SRD 5.2.1 content is bundled. Dungeons & Dragons and D&D are trademarks of Wizards of the Coast; this app is not
affiliated with or endorsed by Wizards of the Coast.

## Sounds

The task sounds (dice roll, critical hit, reveal, turn start, level up, pause requested, handout shown, message received)
are made in the browser from tones and noise by this app's own code (`apps/web/src/lib/audio/taskSounds.ts`). The app
bundles no audio recordings. Music comes from the DM's own files, which stay on their device.
