/** The shell `phax shell` opens when neither `--shell` nor SHELL names one. */
export const DEFAULT_SHELL = "bash";

/** The shell to open: the one chosen (by `--shell`, else SHELL, as the runner resolved it) when
 *  it is defined and non-empty, else {@link DEFAULT_SHELL}. */
export function shellToOpen(chosen: string | undefined): string {
  return chosen === undefined || chosen === "" ? DEFAULT_SHELL : chosen;
}
