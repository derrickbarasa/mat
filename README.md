# Matatu Rush

A top-down arcade driving game set in Nairobi. You drive a nganya (a decked-out matatu): pick up passengers at roadside stages, dodge potholes, bodas and kanjo, and beat the clock to the stage. Spend your fares on a stronger engine, graffiti and a sound system between trips.

The whole game is one HTML file with no build step and no downloads apart from two Google Fonts. It works on a laptop keyboard or a phone touchscreen.

## Play

Open `index.html` in any modern browser.

## Controls

| Action | Keyboard | Phone |
| --- | --- | --- |
| Steer | ← → or A D | ◀ ▶ buttons, on-screen wheel, or tilt |
| Gas | ↑ or W | Gas |
| Brake | ↓ or S | Brake |
| Hoot | Space | Hoot |
| Pause | P or Esc | ❚❚ |
| Sound on/off | M | 🔊 |

Choose phone steering (buttons, wheel or tilt) in the garage or the pause menu.

## How it works

- **Passengers:** stop in the left lane beside a yellow STAGE sign to load people. Each one pays the route fare. Hoot as you approach to call more people over.
- **Kanjo:** checkpoints fine you for carrying more than 14 or speeding through. On some routes a kanjo patrol then chases you; stay ahead until it gives up.
- **Rival Saccos:** rival matatus race you to stages and take the waiting passengers.
- **Routes:** five routes from Odeon → Railways up to Machakos Airport → Thika, then endless routes from Town. Expect rain and night driving, with real Nairobi landmarks along the way.
- **Road events:** roadworks close a lane, broken-down lorries block traffic, and VIP motorcades come through from behind. Get out of the middle lanes or you’ll be fined.
- **Garage:** repair, buy upgrades, repaint, and optionally join a Sacco for a perk. A hired makanga (conductor) boards people faster and calls more riders over, but keeps a cut of every fare.
- **Daily challenge:** everyone who plays on the same date gets the same route, the same starting traffic and the same loaner matatu. Your best score for the day is kept, so you can compare with friends.
- **Achievements:** 14 to unlock, from “Full house” (14 passengers at once) to “Tour guide” (pass every landmark).
- **Strikes:** running out of time or breaking down costs a strike and a tow fee. Three strikes ends the game. Your career is saved in the browser between visits.

The first trip has a short built-in tutorial.

## Tuning

All routes, prices, upgrades and tuning numbers are plain data at the top of the script in `index.html` (`TUNE`, `ROUTES`, `UPGRADES`, `SACCOS`), so the game is easy to rebalance.

## Balance tests

`test-bot.js` runs the game's built-in driving bot headlessly, with no graphics, through whole trips. It needs Node.js.

```sh
node test-bot.js index.html trip1    # trip 1 over 20 seeds: outcome/seconds left/passengers/condition
node test-bot.js index.html career   # three full careers with upgrades bought between trips
node test-bot.js index.html worst2   # every route after a failure: patched-up matatu, no money
```

## Matatu Simulator (3D)

`matatu/` holds a separate 3D driving sim in the style of Bus Simulator Indonesia: you drive a 33-seater nganya (or later a 51-seater coach) on one of three Nairobi routes from Kencom: Thika Road (Ngara, Pangani, Roysambu, Kasarani, Githurai), Westlands (Museum Hill, Westlands, Kangemi, Kileleshwa) or Eastleigh (Ngara, Eastleigh, Juja Road), with a chase, cockpit or orbit camera. It uses Three.js and cannon-es from the jsDelivr CDN through an import map, with no build step.

ES modules don't load from `file://`, so serve the folder:

```sh
cd matatu
python -m http.server 8000    # then open http://localhost:8000/
```

- **Routes:** pick a route before the day starts. Thika Road (45) is long and fast with three rivals. Westlands (23) is town roads with fewer, better-paying passengers and one rival. Eastleigh (9) has big crowds on cheap fares and two rivals. Westlands and Eastleigh turn off the ring road at the lights, and a hint tells you which way. Roads off your route have their own traffic. Routes are defined in `js/world.js`.
- **Shift:** each day runs from 14:00. Drive the route's loops (two on Thika Road, three on the others) and sign off at Kencom by 18:00 for an on-time bonus. At the end a pay summary settles your fares against fines, crash damage, fuel and the owner's daily target, and you keep the rest. Timings and prices are in `js/shift.js`.
- **Day, night and rain:** the light follows the shift clock, with sunset around 18:45. The evening shift (16:30 to 20:30) runs through rush hour (bigger crowds, slower traffic) into the dark, when windows and street lamps light up and you need headlights or the kanjo fine you. Some days it rains: the road gets slippery and fares go up 30%. The menu gives the day's forecast. This lives in `js/sky.js`.
- **Rival matatus:** rival nganyas (purple, black and blue on the minimap) work the same route. They speed, pull into the stage box ahead of you and load whoever is waiting, so you race them to stages or pass one that's loading and take the next stage. One sets off just behind you at the start of each day.
- **Stages:** stop inside the glowing box, open the doors with F, and passengers get off, pay, and board. Fares drop when you brake hard, corner fast, hit bumps fast or crash.
- **Kanjo:** speed cameras (50 km/h in town, 80 on Thika Road) and red-light fines at the junctions.
- **Bus:** raycast-vehicle physics with soft suspension, a 6-speed automatic or manual gearbox, handbrake, indicators, headlights and a sliding door.
- **Garage:** spend take-home pay on a stronger engine (more power, more fuel), better brakes (shorter stops, fewer jolted passengers) a sound system (happy riders tip), and a makanga (conductor, KSh 2,500 to hire, then KSh 600 a shift) who loads people faster, calls your stops, shouts more people over while you wait with the doors open, and keeps waiting passengers from rivals as you pull in. For KSh 45,000 you can trade up to a 51-seater coach: bigger crowds wait for it at the stages, but it's heavier, burns more fuel and the owner's target rises to KSh 6,500. Prices and effects are in `js/garage.js`. Pick one of three built-in liveries, or upload your own PNG livery or a `.glb` bus model.
- **Code:** `js/world.js` (route, junctions, buildings, stages), `js/shift.js`, `js/sky.js`, `js/garage.js`, `js/busPhysics.js`, `js/busVisuals.js`, `js/traffic.js`, `js/passengers.js`, `js/audio.js`, `js/controls.js`, `js/hud.js`, `js/main.js`.

All sound is synthesised in the browser with the Web Audio API, so there are no audio files and no copyrighted music. The Saccos are fictional.
