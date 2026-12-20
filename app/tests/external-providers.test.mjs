import test from 'node:test';
import assert from 'node:assert/strict';
import {parseLtspiceAscii} from '../external-assets/ltspice-ascii.mjs';

const fixture=[
 'Title: synthetic parser test; NOT a native execution',
 'Date: for verification only',
 'Plotname: Transient Analysis',
 'Flags: real forward',
 'No. Variables: 3',
 'No. Points: 3',
 'Variables:',
 '  0 time time',
 '  1 V(out) voltage',
 '  2 V(in) voltage',
 'Values:',
 '0 0',
 '  0',
 '  0',
 '1 1e-3',
 '  6.3212056e-1',
 '  1',
 '2 6e-3',
 '  9.975212e-1',
 '  1',
 ''
].join('\r\n');
test('offline ASCII RAW parser (handwritten fixtures, no Windows native claim)',()=>{
 const p=parseLtspiceAscii(fixture);
 assert.deepEqual(p,[{t:0,values:{in:0,out:0}},{t:.001,values:{in:1,out:.63212056}},{t:.006,values:{in:1,out:.9975212}}]);
 assert.deepEqual(parseLtspiceAscii(Buffer.from('\uFEFF'+fixture,'utf16le')),p);
 assert.deepEqual(parseLtspiceAscii(new TextEncoder().encode(fixture)),p);
 const negative=[
  [fixture.replace('Values:','Binary:'),'LTSPICE_BAD_FORMAT'],
  [fixture.replace('real forward','complex forward'),'LTSPICE_BAD_FORMAT'],
  [fixture.replace('real forward','real stepped'),'LTSPICE_BAD_FORMAT'],
  [fixture.replace('V(out)','V(in)'),'LTSPICE_BAD_FORMAT'],
  [fixture.replace('No. Points: 3','No. Points: 4097'),'LTSPICE_OUTPUT_SIZE'],
  [fixture.replace('1e-3','0'),'LTSPICE_BAD_VALUE'],
  [fixture.replace('6e-3','5e-3'),'LTSPICE_BAD_VALUE'],
  [fixture.replace('6.3212056e-1','NaN'),'LTSPICE_BAD_VALUE'],
  [fixture.replace('6.3212056e-1','1e999'),'LTSPICE_BAD_VALUE'],
  [fixture.replace('6.3212056e-1',''),'LTSPICE_BAD_FORMAT'],
 ];
 for(const [f,code] of negative)assert.throws(()=>parseLtspiceAscii(f),{code});
});
