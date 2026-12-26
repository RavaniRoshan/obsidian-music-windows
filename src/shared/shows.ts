export interface ArtistShow {
  id: string
  title: string
  startDateIso: string
  endDateIso: string | null
  badgeMonth: string
  badgeDay: string
  formattedShortDate: string
  formattedFullDateTime: string
  formattedTime: string | null
  venueName: string
  city: string
  region: string | null
  country: string | null
  streetAddress: string | null
  whereSummary: string
  fullAddress: string
  latitude: number | null
  longitude: number | null
  imageUrl: string | null
  eventUrl: string | null
  ticketUrl: string | null
  lineup: string[]
  description: string | null
  statusLabel: string
  isCancelledOrPostponed: boolean
  isUpcoming: boolean
}

export interface ArtistShowsResult {
  artistUrl: string | null
  shows: ArtistShow[]
  hasUpcoming: boolean
}
