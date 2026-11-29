import assert from 'node:assert/strict'
import test from 'node:test'
import { isLikelyShort, shouldExcludeShorts } from '../src/lib/shorts'

const hidden = { id: 'tech', exclude_shorts: true }
const visible = { id: 'music', exclude_shorts: false }

test('Shorts are excluded by default and inherit the relevant category', () => {
    assert.equal(shouldExcludeShorts({}, []), true)
    assert.equal(shouldExcludeShorts({}, [hidden]), true)
    assert.equal(shouldExcludeShorts({}, [hidden, visible]), false)
    assert.equal(shouldExcludeShorts({}, [hidden, visible], 'tech'), true)
    assert.equal(shouldExcludeShorts({}, [hidden, visible], 'music'), false)
})

test('an explicit channel choice overrides its categories in either direction', () => {
    assert.equal(shouldExcludeShorts({ exclude_shorts: false }, [hidden], 'tech'), false)
    assert.equal(shouldExcludeShorts({ exclude_shorts: true }, [visible], 'music'), true)
    assert.equal(shouldExcludeShorts({ exclude_shorts: null }, [visible]), false)
})

test('recognizes marked Shorts without durations and includes the three minute boundary', () => {
    assert.equal(isLikelyShort({ title: 'Neu #Shorts' }), true)
    assert.equal(isLikelyShort({ title: '#short Ein Clip', duration: null }), true)
    assert.equal(isLikelyShort({ title: 'A short history of time' }), false)
    assert.equal(isLikelyShort({ title: 'Video', duration: 'PT3M' }), true)
    assert.equal(isLikelyShort({ title: 'Video', duration: 'PT3M1S' }), false)
    assert.equal(isLikelyShort({ title: 'Video', duration: 'PT1H' }), false)
    assert.equal(isLikelyShort({ title: 'Live', duration: 'PT0S' }), false)
    assert.equal(isLikelyShort({ title: 'Unknown' }), false)
})
