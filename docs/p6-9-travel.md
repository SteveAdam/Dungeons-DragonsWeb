# P6-9: travel planner and travel days

## Rules (from the SRD 5.2.1 PDF)

- **Travel Pace table:** Fast is 4 miles an hour and 30 a day, Normal is 3 and 24, Slow is 2 and 18. This table, with each pace's effect, already lived in `environment.ts` (`TRAVEL_PACE`).
- **Terrain:** the SRD does not halve travel speed in difficult terrain. Its Travel Terrain table gives each terrain a maximum pace instead (a swamp or mountain allows Slow at most). `effectivePace` applies that limit, leg by leg.
- **Extended Travel:** each hour past 8 calls for a Constitution save, DC 10 + 1 per hour past 8, or the traveller gains 1 Exhaustion level. The planner and the day report list the DCs.
- **App rules:**
  - A travel day of other than 8 hours covers the day's miles in proportion.
  - Water is crossed at the chosen pace (the vessel decides in play).
  - A point belongs to the smallest region drawn around it.

## Engine (`packages/rules-engine/src/travel.ts`)

- `routeLength`, `pointAtMile` and `regionAt` measure the route and find points and regions along it.
- `segmentRoute` splits a route by the regions it passes through.
- `travelTime(distance, pace, terrain, hoursPerDay)` gives the hours, the days, the stops and the save DCs.
- `planJourney` plans a route day by day: each day's miles, the regions it passes through, where it stops and whether it arrives.

## Database (`0050_travel.sql`)

- **Scale:** the map's scale stays `maps.scale_width` and `scale_unit` (0006); `map_miles_per_px` gives it per pixel, so no second scale column was added. The calibration tool writes `scale_width`.
- **`travel_routes`:**
  - The DM writes routes only through functions: `save_route`, `delete_route`, `set_route_shared`, `start_journey` and `end_journey`.
  - A group has at most one journey under way.
  - A player reads a route only when it is their group's and it is shared.
- **`travel_route_days`:** an append-only record of each day, readable only by the DM.
- **`travel_day`:** run by the service role on behalf of the roll Edge Function. In one step it:
  - moves the clock;
  - takes the group through each region of the day, so path steps (P6-7) and finds (P3-3) follow;
  - rolls each region's random encounters (P3-2);
  - stops the group for the night.

  Asking for a day already travelled is refused, so a double click cannot travel twice.

- **Shared bodies:** the bodies of `roll_random_encounter` and `move_group` moved into `encounter_roll_core` and `passive_reveals`, so a travel day can use them. Both functions behave as before.

## Roll function

The roll function gains an action: `travel-day { campaignId, routeId, clock: day | travel | none }`. Only the DM may call it. The engine plans the day, and the answer includes the weather where the group stops on the new day. Weather now uses the group token's own spot when it has one, and the middle of its region otherwise.

## Screens

- **Calibrate scale** (DM, prep mode): click two points a known distance apart, then enter the real distance.
- **Travel** (DM):
  - The planner draws waypoints and shows the distance, the hours, the travel days, each night's stop and the regions crossed. It also notes terrain slowdowns and the forced-march saves.
  - The Journeys panel starts a journey for a group. "Advance a day" offers three clock choices: 24 hours, the travel hours or not at all. Moving the clock while another group has the spotlight or a combat is under way asks first, as in P6-3.
  - Each day's report lists the encounter rolls, what the group noticed and the weather card.
  - The panel also has "Share route with the group", "End journey" and the list of days travelled.
- **Players:** with the route shared, players see it on the map with its stops, plus a line such as "The Walkers’ journey, Across the Vale: day 2 of 3 travelled."
