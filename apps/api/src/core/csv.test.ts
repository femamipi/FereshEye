import { describe, expect, it } from 'vitest';
import { encodeCsv } from './csv.js';

describe('CSV encoding', () => {
  it('uses RFC 4180 quoting and neutralizes spreadsheet formulas', () => {
    expect(
      encodeCsv(
        ['name', 'note', 'amount'],
        [
          ['Smith, Jane', 'He said "yes"', 12.5],
          ['=HYPERLINK("bad")', '+1', null],
        ],
      ),
    ).toBe(
      '"name","note","amount"\r\n' +
        '"Smith, Jane","He said ""yes""","12.5"\r\n' +
        `"'=HYPERLINK(""bad"")","'+1",""\r\n`,
    );
  });

  it('rejects rows whose width differs from the declared projection', () => {
    expect(() => encodeCsv(['one'], [['one', 'two']])).toThrow(
      'CSV row width does not match header width',
    );
  });
});
