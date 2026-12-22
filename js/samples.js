/* 第一次開啟時的範例關卡。test/engine.test.js 會重播解法，確認它們過得了關。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.HaulingSamples = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  return [
    {
      game: 'heroes-of-hauling',
      version: 1,
      name: '範例：三人同行',
      objects: [
        '########',
        '#1c.T..#',
        '#......#',
        '#2T.####',
        '#......#',
        '#3.cT###',
        '########',
      ],
      floor: [
        '........',
        '...y..*.',
        '....Y.*.',
        '........',
        '....B.*.',
        '.b......',
        '........',
      ],
    },
  ];
});
