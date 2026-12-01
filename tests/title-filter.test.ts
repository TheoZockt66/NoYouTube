import assert from 'node:assert/strict'
import test from 'node:test'
import { matchesTitleFilter, normalizeTitleFilter, parseTitleFilters, serializeTitleFilters } from '../src/lib/title-filter'

test('the Tagesschau title rule accepts the evening broadcast and rejects other editions', () => {
    assert.equal(matchesTitleFilter('tagesschau 20:00 Uhr, 30.11.2026', '20:00 Uhr'), true)
    assert.equal(matchesTitleFilter('tagesschau 18:00 Uhr, 30.11.2026', '20:00 Uhr'), false)
    assert.equal(matchesTitleFilter('tagesthemen 22:15 Uhr', '20:00 Uhr'), false)
})

test('title rules ignore letter case, pasted whitespace and visually equivalent Unicode characters', () => {
    assert.equal(matchesTitleFilter('TAGESSCHAU 20:00\u202fUHR, 30.11.2026', '  20:00   Uhr  '), true)
    assert.equal(matchesTitleFilter('tagesschau ２０：００ Uhr', '20:00 Uhr'), true)
    assert.equal(normalizeTitleFilter(' 20:00\u00a0  Uhr\n'), '20:00 Uhr')
})

test('an empty title rule allows all titles and punctuation remains part of a literal phrase', () => {
    for (const filter of [undefined, null, '', ' \u00a0 ']) assert.equal(matchesTitleFilter('Beliebiger Titel', filter), true)
    assert.equal(matchesTitleFilter('Podcast am Abend', 'Podcast, News'), false)
})

test('multiple title filters match any one phrase while preserving literal punctuation', () => {
    const filter = serializeTitleFilters(['20:00 Uhr', '18:00 Uhr', 'Podcast, News'])
    assert.equal(matchesTitleFilter('tagesschau 20:00\u202fUHR', filter), true)
    assert.equal(matchesTitleFilter('tagesschau 18:00 Uhr', filter), true)
    assert.equal(matchesTitleFilter('Podcast, News vom Abend', filter), true)
    assert.equal(matchesTitleFilter('tagesthemen 22:15 Uhr', filter), false)
    assert.equal(matchesTitleFilter('Podcast am Abend', filter), false)
})

test('title filters round trip through the existing text field without blank or duplicate phrases', () => {
    const filters = [' 20:00\u00a0  Uhr ', '', '２０：００ UHR', '18:00 Uhr', ' \t ', 'Podcast, News']
    const stored = serializeTitleFilters(filters)
    assert.equal(stored, '20:00 Uhr\n18:00 Uhr\nPodcast, News')
    assert.deepEqual(parseTitleFilters(stored), ['20:00 Uhr', '18:00 Uhr', 'Podcast, News'])
    assert.deepEqual(parseTitleFilters(' 20:00 Uhr \r\n\r\n18:00 Uhr\r20:00 UHR\n'), ['20:00 Uhr', '18:00 Uhr'])
    assert.deepEqual(parseTitleFilters('Podcast, News'), ['Podcast, News'])
    assert.equal(serializeTitleFilters([]), null)
    assert.equal(serializeTitleFilters(['', ' \u00a0 ']), null)
    assert.equal(matchesTitleFilter('Beliebiger Titel', '\n \r\n'), true)
})
