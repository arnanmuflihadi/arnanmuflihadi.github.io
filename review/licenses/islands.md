# Source and license record

The approved Q3-C byte inventory is in [source-inventory.json](source-inventory.json). The shipped `inputs/SHA256SUMS` verifies each copied asset and source file. [FROZEN.sha256](FROZEN.sha256) checks the existing B2 world, standalones and dragon dependencies before the builder runs. The B2 source inventory accompanies the preview. The launcher serves local files; no new vendor downloads or paid files are required.

| Frozen asset | Source and license |
| --- | --- |
| `models/npc/npc-kit.glb` | Quaternius [Universal Base Characters Standard](https://quaternius.itch.io/universal-base-characters) and [Modular Character Outfits: Fantasy Standard](https://quaternius.itch.io/modular-character-outfits-fantasy). CC0 1.0 per the licensed standard archives recorded in the Merchant NPC asset register. The existing derivative contains 11 variants on the 65-joint NPC rig. |
| `models/npc/npc-anims.glb` | Quaternius [Universal Animation Library Standard](https://quaternius.itch.io/universal-animation-library) and [Universal Animation Library 2 Standard](https://quaternius.itch.io/universal-animation-library-2). CC0 1.0. The approved in-place derivative contains 26 clips. |
| `models/q3-balance.glb` | Existing Avramania `mdvl_food_scales_01` derivative, recorded as CC0 in Merchant Q3-B. Split and levelled in Blender in the approved baseline. |
| Jade Dragon, Transit, Merchant built scene and wildlife | Frozen R3-B2 dependencies. The dragon GLB, rig, animation set and sound files are byte-identical B2 inputs. Source details are preserved in the B2 inventory and earlier R2.3/R2.2 source records. |

This phase creates no mesh, texture, animation, character or research content.
