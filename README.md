# Meshyra: The Evertrace

![The title screen: Meshyra on a flowered hillside, looking out at the mountains at sunset](screenshots/title-screen.jpg)

A 3D action game for the browser. Meshyra is a young mage who fights with her bare hands and the magic of one
element. Monsters come at her from every side, her spells strike on their own, and she grows stronger with every
level. Between fights there is a whole valley to explore.

**Chapter One: The Rune Valley.** The sun is going down over the valley and the rune circle is still asleep. The
south gate is behind her and Thornmaw's field lies to the north.

![In the game: Meshyra pours a jet of fire at a Moss Golem while a Gloom Slime closes in and the Storm Lizard's health bar shows at the top](screenshots/in-game.jpg)

## The valley

Meshyra starts in the courtyard of a manor at the south end of the valley, among a herb garden, a fountain, a
greenhouse and a training dummy. Past the gate, an old elder waits for her, and the Wildbond Forest opens up beyond:

- **The rune circle** at the heart of the valley, with three sleeping stone altars around it: fire, water and
  flowers.
- **Three lost things** that wake the altars:
  - the First Ember, on the Molten Stones in the ring of floating stones;
  - the Hanging Lotus, above the still water by the boat dock on the big lake;
  - the Green Leaf, the last one on a tree the lightning split.
- **The Star Tree**, a silver tree guarded by the Storm Lizard. Something waits for whoever defeats it.
- **The canyon mountain**, snow-capped across the lake, best seen from the end of the dock.
- **Thornmaw**, the thorn beast, in the field to the north.

Along the way are flowers, mushrooms, crystals and old bones to gather. A Rainbow Dumpling or a Sea Sphere gives her
a random blessing for a few seconds. Short films play at the turning points of her journey.

## Five elements

At the five-element altar in the courtyard, Meshyra takes the flame of one element. It gives her a first spell. As
she levels up she chooses new spells from that element, and she can charge an Ultimate and set it off with **R**.

| Element | How it fights | First spell | Ultimate |
|---|---|---|---|
| Fire | Big bursts and area explosions. | Ember Bolt | Fire Orbs |
| Water | Control and protection: pushes foes back, slows them and shields her. | Plasma Bolt | Torrent Beam |
| Thunder | Fast single hits, lightning that jumps from foe to foe, and a shield. | Astral Bolt | Storm Field |
| Frost | Slows and freezes foes so her other spells land. | Ice Lance | Ice Rune |
| Poison | Damage that keeps working: pools, rays and splashes that hurt for a while. | Venom Shot | Venom Ray |

At each level-up she picks one of three offers. She can reroll the offers or skip a level for extra experience, a
few times per run.

## Monsters

Gloom Slimes, Leafwing Beetles, Crystal Wasps, Blast Jellies, Crystal Boars, Mossback Guardians, Spark Wisps, Moss
Golems, Rock Golems and Rock Throwers live in the forest, in packs at their gathering places. Each has its own way of
attacking: boars charge, jellies burst into poison and throwers hurl rocks from afar. The Storm Lizard and Thornmaw
are fights of their own.

## Endless

No story, only a clearing and whatever comes out of the trees. Choose one of the five elements and hold out. The
monsters start small and level up with Meshyra: every level she gains, they gain one too, and new kinds join the
hunt. Your best run is remembered.

## The Evertrace Album

![The Evertrace Album: the Everyday memories hang as eight round pendants from a silver star tree](screenshots/album.jpg)

The memories Meshyra collects hang from a silver star tree:

- **Journey:** the story's moments. Each film can be watched again here.
- **Everyday:** 40 pictures in eight series of five, earned by playing. Taking each element, hunting monsters,
  levelling up, getting back up after a fall, tasting a dumpling and lasting in Endless each earn one.
- **Bonds:** a memory the rune stones give back to her, and a letter someone hid for her.
- **Treasured:** the pictures you have marked as favourites.

## Controls

| Key | Action |
|---|---|
| Mouse | Look around (click the game to take the mouse) |
| W A S D or arrow keys | Move |
| Shift | Walk / run |
| Z | Stroll |
| Space | Dash |
| F | Jump |
| E | Interact: pick up, set down, take a flame, skip a film |
| R | Ultimate |
| Scroll wheel | Zoom |
| C | Reset the view |
| Tab | Her spells |
| Esc | Pause |
| 1 / 2 / 3 | Choose a level-up offer |
| F / X | Reroll / skip a level-up |

Settings on the title screen cover volume, music, sound effects, full screen, drifting motes and reduced motion. Your
progress, settings and album are kept in the browser.

## Playing it

Meshyra runs in a desktop browser with keyboard and mouse. To play it from this repository you need
[Node.js](https://nodejs.org/) 20.19 or later:

```sh
npm install
npm run dev        # then open http://localhost:5173/
```

To put it on a website, run `npm run build` and copy everything in `dist/` to the root of the site.

## Credits

Every 3D model in the game was made with Meshy AI: Meshyra, the elder, every monster, Thornmaw, the manor and the
treasures along the way.
