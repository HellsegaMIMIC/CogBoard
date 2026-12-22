// Lightweight operation IDs, separate from any evaluator or Math.js initialization.
export const operations=Object.freeze(['multiply','transpose','determinant','add','scale','dot','outer','softmaxRows','correlate1d','solve','leastSquares']);
export const scienceOperations=Object.freeze(['exact','symbolicDet','differentiate','integrate','gradient']);
// Compatibility metadata for the legacy math editor and exports.
export const mathTypes=new Set(['matrix','vector','scalar','function','calculation','vectorPlot','functionPlot','science']);

// Explicit training commands are not graph operations. The whiteboard DAG remains acyclic.
export const trainingOperation='nnRun';
