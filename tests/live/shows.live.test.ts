import { describe, expect, it } from 'vitest'
import { clearArtistShowsCache, showsForArtist } from '../../src/main/shows/ArtistShowsRepository'

describe('Songkick artist shows (live)', () => {
  it('finds upcoming shows for a major artist', async () => {
    clearArtistShowsCache()
    const res = await showsForArtist('Charli xcx')
    console.log('SHOWS Charli xcx:', res ? `${res.shows.length} shows, url=${res.artistUrl}` : 'null')
    expect(res).not.toBeNull()
    expect(res!.artistUrl).toContain('songkick.com')
    expect(res!.shows.length).toBeGreaterThan(0)
    const show = res!.shows[0]
    expect(show.venueName.length).toBeGreaterThan(0)
    expect(show.startDateIso.length).toBeGreaterThan(0)
    expect(show.isUpcoming).toBe(true)
  }, 60_000)

  it('caches results per normalized artist name', async () => {
    const t0 = Date.now()
    const res = await showsForArtist('charli xcx')
    const elapsed = Date.now() - t0
    expect(res?.shows.length ?? 0).toBeGreaterThan(0)
    expect(elapsed).toBeLessThan(500)
  })
})
