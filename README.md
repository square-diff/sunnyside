# Sunnyside

See where the sun lands in a home, any minute of the year. Pick a place, turn the room to face the right way, put in windows and what's opposite. It runs entirely in the browser: no server, no account, and it works with the internet off once it has loaded.

**[Open Sunnyside](https://square-diff.github.io/sunnyside/)**

![A room in Lisbon on a December afternoon: low sun reaches from two windows right across the floor. Below it, a band shows every minute of the year with sun in the room.](assets/december.jpg)

| You're about to… | What Sunnyside tells you |
|---|---|
| view a flat on a bright June morning | when the sun comes in during December, and whether there are weeks with none at all |
| buy plants | which ones will do well or get by in each spot, indoors or on a balcony |
| put a desk somewhere | when the sun would be in your eyes or on the screen, and where to sit instead |
| live with a room that cooks | how much summer sun heat the glass lets in, and what depth of shade helps without losing much winter sun |

## Run it

Needs Node 22.18 or newer.

```bash
npm install
npm run dev
```

`npm run build` writes a static site to `dist/`. Any static host works. `_headers` adds extra protection on Netlify and Cloudflare Pages; on GitHub Pages, turn Pages on (source: GitHub Actions) and set the repository variable `DEPLOY_PAGES` to `true`.

Camera, compass and location only work over HTTPS or on localhost.

## How it works

The sun's position comes from the NOAA and Meeus formulas. Rays are followed from the room through your windows, past the buildings, trees and skyline you put outside. The year is worked out as 53 weeks of 144 ten-minute steps. Daylight for plants is given under a clear sky and under a grey one, and the real figure usually falls between them. Sun heat uses standard clear-sky formulas (Meinel, Haurwitz) and ordinary double glazing.

The tests compare the sun's position with NREL's reference algorithm at random places and times in eight cities, from Tromsø to Sydney (within 0.03 degrees), and check that the bright shapes drawn on the floor match the rays behind the numbers. A second implementation, written in Python without looking at this one, gave the same hours of sun in 15 varied rooms, balconies and gardens to within a minute a day.

You can trace the skyline with a phone: stand at the window and sweep along the rooftops. The phone's compass points to magnetic north, not true north, and no correction is applied.

## How it stays private

- There is no server to send anything to. A content security policy built into the page only allows it to talk to the place it was loaded from.
- A shared link keeps the room in the part after `#`, which browsers do not send. Anyone you give the link to can see the room and its place.
- Location is only read when you ask, and rounded to about a kilometre.
- The camera is only shown on screen. It is never recorded or saved.
- Saved rooms stay in your browser's storage.

## What it can't do

- It has no weather data. Hours of sun are for clear days.
- It ignores light bouncing off walls, floors and buildings.
- Trees are solid all year, leaves or not.
- Phone compasses can be 10 degrees off or more.
- Plant needs are general guides; varieties differ.
- It is not a substitute for a solar or overheating survey.

## Work on it

`src/engine` holds the sun and light model. `npm run cities` rebuilds the offline city list.

```bash
npm run check
npm run build && npm run test:e2e
```

MIT licensed. Built on Svelte, Vite, three.js, Fraunces and Instrument Sans. City list from [GeoNames](https://www.geonames.org) (CC BY 4.0); see `THIRD_PARTY_LICENSES`.
