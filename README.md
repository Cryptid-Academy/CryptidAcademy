# Cryptid Academy (V0)

Cosy cryptozoology catch-and-tame game for the Decentraland Foundation.

1. `npm install`
2. `npm start` for the local preview, `npm run build` to bundle and typecheck.
3. `npm test` runs the server logic tests.

Game data lives in `shared/data/*.json`. The design and planning documents (`CLAUDE.md`, `docs/`) are private and are not part of this repository.

## Licence

- **Code:** open source under the [Apache License 2.0](LICENSE).
- **Art, audio, story, characters, writing, names and the game's identity:** © 2026 KJ Walker, all rights reserved. They may not be reused. See [LICENSE-ASSETS.md](LICENSE-ASSETS.md).
- Third-party material keeps its own licence (credits below).

## Credits

- Forest ambience (`assets/scene/Sounds/Ambience/`, cut into short clips): "Forest Birds Wind Dark Haunted Outdoor Eerie Atmo Atmosphere Cinematic" by [szegvari](https://freesound.org/people/szegvari/) on Freesound, https://freesound.org/people/szegvari/sounds/617747/ (CC0 1.0).
- Sound effects from Freesound, all CC0 1.0 (credit is not required, given with thanks):
  - NPC chatter: "Vintage Typewriter Key Press Sound Effect" by brktkrgll, https://freesound.org/people/brktkrgll/sounds/856165/
  - Creature spells: "old timey magic.wav" by jcookvoice, https://freesound.org/people/jcookvoice/sounds/609390/; "Magic Dispell" by qubodup, https://freesound.org/people/qubodup/sounds/817464/
  - Dances and random occurrences: "Drip Drop.wav" by AhyanKhan101, https://freesound.org/people/AhyanKhan101/sounds/636715/; "Sympatheque Guit B 3.OGG" by gregstermatic, https://freesound.org/people/gregstermatic/sounds/336692/; "[Wrd] 006.aif" by ErrorCell, https://freesound.org/people/ErrorCell/sounds/34399/; "waltz_op_69_no_2_b_minor_3.ogg" and "waltz_op_posth_a_minor_3.flac" by Kardithron, https://freesound.org/people/Kardithron/sounds/433856/ and https://freesound.org/people/Kardithron/sounds/433848/
  - Creatures sniffing and eating bait: "2 sniffing noises" by ldman165, https://freesound.org/people/ldman165/sounds/416863/; "Dog Sniffing" by Burp_F_Fury, https://freesound.org/people/Burp_F_Fury/sounds/721000/; "small dog eats pieces of cucumber and carrot" by druki, https://freesound.org/people/druki/sounds/586454/; "swallow gobble up" by lipalearning, https://freesound.org/people/lipalearning/sounds/435957/; "heavy_swallow.wav" by Mikes-MultiMedia, https://freesound.org/people/Mikes-MultiMedia/sounds/368711/
  - Creature scuttle and rummaging: "Scuttling in the Bushes" by FairhavenCollection, https://freesound.org/people/fairhavencollection/sounds/874461/; "Cardboard_Rummaging_01.wav" by BenDrain, https://freesound.org/people/bendrain/sounds/487847/
  - Second day track and night/fog wind: "Solar winds (Perfect loop, smaller size)" by cookiespolicy, https://freesound.org/s/580833/; "Wind whistle" by szegvari, https://freesound.org/people/szegvari/sounds/559478/ (both CC0 1.0)
  - Night and fog warning: "Single Bell ring" by Kastreatfield, https://freesound.org/people/Kastreatfield/sounds/873304/
  - Camera flash: "Vintage Camera Flash Powder and Shutter" by Werra, https://freesound.org/people/Werra/sounds/232130/
- Rain (`assets/scene/Sounds/Ambience/rainLoop.mp3`, cut into a loop): "rain_mod.wav" by [nabarlet](https://freesound.org/s/612162/) (CC0 1.0), which its page says is taken from a rainfall recording by InspectorJ on Freesound.
- Also from Freesound (originals as named; each sound's page states its licence):
  - Dance music (`Music/danceMandolin.mp3`): "mandolin riff with ambiance" by echocinematics, https://freesound.org/s/162700/
  - Dance music (`Music/danceHero.mp3`): "enterhero" by kaunaj, https://freesound.org/s/467315/
  - The game plays `danceMandolinLoud.mp3` and `danceHeroLoud.mp3`: the two above made louder by `tools/dance_music.py`.
  - Refused tap (`Fx/error.mp3`): "UI interaction error beep (ghost metro ticket)" by tommasomotteran, https://freesound.org/s/859155/
  - Button taps (`Fx/tapA.mp3` to `tapF.mp3`, cut from one recording): "touch tone telephone buttons" by loganzsound, https://freesound.org/s/878283/
- Background music (`assets/scene/Sounds/Music/lanterns.mp3`, `quietShelves.mp3`, `twilight.mp3`): KJ Walker, made with ElevenLabs.
- Made for this project with code (synthesised): the telephone ring, hurt thud, footfall, dust-mote loop, vigil music, and the typewriter key and bell.
- Carried over from KJ Walker's earlier scene, original source not recorded: `PopcornSound_Short.mp3`, `moneySound.mp3`, `Music/crowdCheer.mp3`.
