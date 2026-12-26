import { describe, expect, it } from 'vitest'
import { cleanArtistName, normalizedName, parseDateInfo, parseMusicEventsFromHtml, selectBestArtistPath, unescapeHtml } from '../../src/main/shows/ArtistShowsRepository'

describe('ArtistShows helpers (port of ArtistShowsRepository.kt)', () => {
  it('unescapes HTML and normalizes names', () => {
    expect(unescapeHtml('Coldplay &amp; Friends &#39;Live&#39;')).toBe("Coldplay & Friends 'Live'")
    expect(cleanArtistName('Hanumankind - Topic')).toBe('Hanumankind')
    expect(cleanArtistName('A.R. Rahman VEVO')).toBe('A.R. Rahman')
    expect(normalizedName('A.R. Rahman')).toBe('arrahman')
    expect(normalizedName('  Beyoncé  ')).toBe('beyonce')
  })

  it('selects the best artist path from Songkick search HTML (prefers exact, non-tribute, most events)', () => {
    const html = `
      <ul>
        <li class="artist"><a href="/artists/111-hanumankind-tribute"><strong>Hanumankind Tribute Band</strong></a><span>50 upcoming events</span></li>
        <li class="artist"><a href="/artists/222-hanumankind"><strong>Hanumankind</strong></a><span>4 upcoming events</span></li>
        <li class="artist"><a href="/artists/333-hanumankind"><strong>Hanumankind</strong></a><span>9 upcoming events</span></li>
        <li class="artist"><a href="/artists/444-other"><strong>Other Artist</strong></a><span>1 upcoming event</span></li>
      </ul>`
    expect(selectBestArtistPath(html, 'Hanumankind')).toBe('/artists/333-hanumankind')
    expect(selectBestArtistPath(html, 'Hanumankind Tribute Band')).toBe('/artists/111-hanumankind-tribute')
    expect(selectBestArtistPath(html, 'Not There')).toBeNull()
  })

  it('falls back to token containment when there is no exact match', () => {
    const html = `<li class="artist"><a href="/artists/555-coldplay"><strong>Coldplay (Band)</strong></a><span>12 upcoming events</span></li>`
    expect(selectBestArtistPath(html, 'Coldplay')).toBe('/artists/555-coldplay')
  })

  it('parses dates and formats badges/times', () => {
    const today = new Date(2026, 0, 1)
    const info = parseDateInfo('2026-07-10T20:00:00+05:30', null, today)
    expect(info).not.toBeNull()
    expect(info?.badgeMonth).toBe('JUL')
    expect(info?.badgeDay).toBe('10')
    expect(info?.formattedShortDate).toBe('Jul 10, 2026')
    expect(info?.formattedTime).toBe('8:00 PM')
    expect(info?.isUpcoming).toBe(true)
    expect(info?.formattedFullDateTime.startsWith('Fri, Jul 10, 2026')).toBe(true)

    const past = parseDateInfo('2020-01-01T10:00:00', null, today)
    expect(past?.isUpcoming).toBe(false)
    const midnight = parseDateInfo('2026-03-05', null, today)
    expect(midnight?.formattedTime).toBeNull()
    expect(midnight?.formattedShortDate).toBe('Mar 5, 2026')
    expect(parseDateInfo('not a date', null, today)).toBeNull()
  })

  it('parses MusicEvent JSON-LD blocks with artist matching, filtering past/cancelled/other artists', () => {
    const html = `
      <html><head>
      <script type="application/ld+json">
      [
        {
          "@type": "MusicEvent",
          "name": "Hanumankind @ Venue A",
          "startDate": "2026-07-10T20:00:00+05:30",
          "location": { "name": "Venue A", "address": { "addressLocality": "Mumbai", "addressRegion": "Maharashtra", "addressCountry": "India", "streetAddress": "123 Main St" } },
          "performer": [{ "name": "Hanumankind" }],
          "offers": [{ "url": "https://www.songkick.com/tickets/1" }],
          "url": "https://www.songkick.com/concerts/1?utm_source=test&utm_medium=organic",
          "image": "http://images.songkick.com/a.jpg",
          "description": "A &amp; B"
        },
        {
          "@type": "MusicEvent",
          "name": "Old Show",
          "startDate": "2020-01-01",
          "location": { "name": "Old Venue", "address": { "addressLocality": "Delhi" } },
          "performer": [{ "name": "Hanumankind" }]
        },
        {
          "@type": "MusicEvent",
          "name": "Cancelled Show",
          "startDate": "2026-08-01",
          "eventStatus": "https://schema.org/EventCancelled",
          "location": { "name": "X", "address": { "addressLocality": "Y" } },
          "performer": { "name": "Hanumankind" }
        },
        {
          "@type": "MusicEvent",
          "name": "Other Artist @ Z",
          "startDate": "2026-09-01",
          "location": { "name": "Z", "address": { "addressLocality": "Z" } },
          "performer": [{ "name": "Someone Else" }]
        }
      ]
      </script></head></html>`
    const result = parseMusicEventsFromHtml(html, 'Hanumankind', 'https://www.songkick.com/artists/222-hanumankind', new Date(2026, 0, 1))
    expect(result.hasUpcoming).toBe(true)
    expect(result.artistUrl).toBe('https://www.songkick.com/artists/222-hanumankind')
    expect(result.shows.length).toBe(1)
    const show = result.shows[0]
    expect(show.title).toBe('Hanumankind @ Venue A')
    expect(show.venueName).toBe('Venue A')
    expect(show.city).toBe('Mumbai')
    expect(show.region).toBe('Maharashtra')
    expect(show.country).toBe('India')
    expect(show.streetAddress).toBe('123 Main St')
    expect(show.whereSummary).toBe('Venue A · Mumbai, India')
    expect(show.fullAddress).toBe('123 Main St, Mumbai, Maharashtra, India')
    expect(show.ticketUrl).toBe('https://www.songkick.com/tickets/1')
    expect(show.eventUrl).toBe('https://www.songkick.com/concerts/1')
    expect(show.imageUrl).toBe('https://images.songkick.com/a.jpg')
    expect(show.description).toBe('A & B')
    expect(show.lineup).toEqual(['Hanumankind'])
    expect(show.statusLabel).toBe('Upcoming')
    expect(show.isUpcoming).toBe(true)
    expect(show.isCancelledOrPostponed).toBe(false)
    expect(show.badgeMonth).toBe('JUL')
    expect(show.badgeDay).toBe('10')
  })

  it('handles a single MusicEvent object (not array) and marks postponed events', () => {
    const html = `<script type='application/ld+json'>{"@type":"MusicEvent","name":"Coldplay @ Stadium","startDate":"2026-11-01T19:30:00","eventStatus":"https://schema.org/EventPostponed","location":{"name":"Stadium","address":{"addressLocality":"London","addressCountry":"UK"}},"performer":{"name":"Coldplay"}}</script>`
    const result = parseMusicEventsFromHtml(html, 'Coldplay', null, new Date(2026, 0, 1))
    expect(result.shows.length).toBe(1)
    expect(result.shows[0].statusLabel).toBe('Postponed')
    expect(result.shows[0].isCancelledOrPostponed).toBe(true)
    expect(result.shows[0].ticketUrl).toBeNull()
    expect(result.shows[0].venueName).toBe('Stadium')
  })

  it('returns an empty result when no events match', () => {
    const html = `<script type="application/ld+json">[{"@type":"MusicEvent","name":"X","startDate":"2026-05-01","location":{"name":"V","address":{"addressLocality":"C"}},"performer":{"name":"Nobody"}}]</script>`
    const result = parseMusicEventsFromHtml(html, 'Somebody', null, new Date(2026, 0, 1))
    expect(result.shows).toEqual([])
    expect(result.hasUpcoming).toBe(false)
  })

  it('ignores malformed JSON-LD blocks', () => {
    const html = `<script type="application/ld+json">{ invalid json }</script>`
    expect(parseMusicEventsFromHtml(html, 'Anyone').shows).toEqual([])
  })
})
