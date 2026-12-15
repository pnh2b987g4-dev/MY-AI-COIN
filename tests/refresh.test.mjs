import test from 'node:test';
import assert from 'node:assert/strict';
import {shouldRefresh,analysisStamp} from '../refresh.mjs';
test('one recalculation per minute, after the last candle has had time to settle',()=>{
 const stamp=analysisStamp(2_500,'history-a',true);
 assert.equal(shouldRefresh(undefined,2500,'history-a'),true);
 assert.equal(shouldRefresh(stamp,3_500,'history-b'),false);
 assert.equal(shouldRefresh(stamp,62_499,'history-c'),false);
 assert.equal(shouldRefresh(stamp,62_500,'history-c'),true);
});
test('initial missing candle history can recover in the same minute',()=>{
 const stamp=analysisStamp(8_000,'0:',false);
 assert.equal(shouldRefresh(stamp,8_005,'0:'),false);
 assert.equal(shouldRefresh(stamp,9_000,'200:0'),true);
});
test('returning after missing multiple intervals recomputes once for the current minute',()=>{
 const stamp=analysisStamp(2_500,'history-a',true);
 assert.equal(shouldRefresh(stamp,382_000,'history-a'),true);
 const updated=analysisStamp(382_000,'history-a',true);
 assert.equal(shouldRefresh(updated,383_000,'history-a'),false);
});
