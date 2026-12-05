/* The clock the weather, the season and the time of day of a world are read at: seconds of active play.

   A NAMED IMPROVEMENT over the legacy game (LEGACY 1.8.9 main.js, `openLandingVista` 11047: `perfTime()`, the seconds
   since the page was opened). Active play is stored with the save, so a world shows the same weather, season and time
   of day before and after a reload; and the seconds are held at the second a battle opens until it closes, so the sky
   does not turn during a fight. When the battle closes the clock is the game's own again. */

export interface WeatherClock {
  /** The seconds of active play the weather is read at now. */
  seconds(): number;
  /** A battle opens: the seconds are held at this one. A second call while held changes nothing. */
  hold(): void;
  /** The battle closes. */
  release(): void;
}

/** `activePlayMs` is `SaveRuntime.activePlayMs()`. */
export function createWeatherClock(activePlayMs: () => number): WeatherClock {
  let held: number | null = null;
  return {
    seconds: () => held ?? activePlayMs() / 1000,
    hold() { held ??= activePlayMs() / 1000; },
    release() { held = null; },
  };
}
