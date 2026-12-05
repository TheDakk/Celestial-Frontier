/* The clock the weather, the season and the time of day of a world are read at: seconds of active play.

   A NAMED IMPROVEMENT over the legacy game (LEGACY 1.8.9 main.js, `openLandingVista` 11047: `perfTime()`, the seconds
   since the page was opened). Active play is stored with the save, so a world shows the same weather, season and time
   of day before and after a reload; and the seconds are held still while a battle is open, so the sky does not turn
   during a fight. When the battle closes the clock is the game's own again. */

export interface WeatherClock {
  /** The seconds of active play the weather is read at now. */
  seconds(): number;
}

export function createWeatherClock(deps: {
  /** `SaveRuntime.activePlayMs()`. */
  activePlayMs(): number;
  /** Whether a battle is open. */
  battleOpen(): boolean;
}): WeatherClock {
  let held: number | null = null;
  return {
    seconds() {
      const now = deps.activePlayMs() / 1000;
      if (!deps.battleOpen()) {
        held = null;
        return now;
      }
      held ??= now;
      return held;
    },
  };
}
