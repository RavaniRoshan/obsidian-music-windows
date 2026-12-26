/**
 * Tracks whether "Remove all app data" is in progress so background writers (home cache,
 * scanners, library sync, downloads) stop persisting anything while the data is being removed.
 */
let dataRemovalInProgress = false

export function setDataRemovalInProgress(value: boolean): void {
  dataRemovalInProgress = value
}

export function isDataRemovalInProgress(): boolean {
  return dataRemovalInProgress
}
