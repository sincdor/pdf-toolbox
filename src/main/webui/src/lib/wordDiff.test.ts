import { expect, it } from 'vitest';
import { wordDiff } from './wordDiff';
it('marks inserted and deleted words', () => { expect(wordDiff('one old word', 'one new word')).toEqual([{kind:'same', text:'one'}, {kind:'remove', text:'old'}, {kind:'add', text:'new'}, {kind:'same', text:'word'}]); expect(wordDiff('', 'hello')).toEqual([{kind:'add', text:'hello'}]); });
