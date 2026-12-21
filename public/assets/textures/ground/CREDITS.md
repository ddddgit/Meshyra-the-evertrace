# Ground textures

All four sets are from Poly Haven (https://polyhaven.com), licence CC0, 2K JPG. They are stored here so the game
shows them with no network.

| Folder | Poly Haven asset | Used for (splat channel) |
| --- | --- | --- |
| `grass/` | leafy_grass — https://polyhaven.com/a/leafy_grass | R: grass, the default ground |
| `dirt/` | forest_ground_04 — https://polyhaven.com/a/forest_ground_04 | G: dirt paths, trodden and bare ground |
| `stone/` | rocks_ground_01 — https://polyhaven.com/a/rocks_ground_01 | B: gravel and stony ground, steep slopes |
| `leaves/` | dry_decay_leaves — https://polyhaven.com/a/dry_decay_leaves | A: leaf litter under trees and along walls |

Each folder holds the four source maps — `*_color.jpg` (Diffuse), `*_normal.jpg` (Normal, OpenGL), `*_roughness.jpg`
(Rough), `*_height.jpg` (Displacement) — plus `*_rough_height.jpg`, made here from the last two (roughness in red,
height in green) so the ground shader needs one texture slot for both.
