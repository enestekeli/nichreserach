import { describe, expect, it } from 'vitest';
import { countryFilterActive, isCountryExcluded } from './country.js';

describe('yasak ülke listesi', () => {
  it('takma adları da yakalar — "Hindistan" ile "India" aynı ülke', () => {
    expect(isCountryExcluded('India', ['Hindistan'])).toBe(true);
    expect(isCountryExcluded('Hindistan', ['India'])).toBe(true);
  });

  it('listede olmayan ülke geçer', () => {
    expect(isCountryExcluded('Germany', ['India'])).toBe(false);
  });

  it('ülke BİLİNMİYORSA yasaklanmaz — yasak kanıt ister', () => {
    expect(isCountryExcluded(null, ['India'])).toBe(false);
    expect(isCountryExcluded('', ['India'])).toBe(false);
    expect(isCountryExcluded('   ', ['India'])).toBe(false);
  });

  it('boş ya da null liste hiçbir şeyi yasaklamaz', () => {
    expect(isCountryExcluded('India', null)).toBe(false);
    expect(isCountryExcluded('India', [])).toBe(false);
  });

  it('yalnızca yasak liste doluysa bile ülke isteği gerekir', () => {
    // "Hakkında" isteği yasak listesi için de atılmalı, yoksa filtre çalışmaz.
    expect(countryFilterActive(null, ['India'])).toBe(true);
    expect(countryFilterActive(null, null)).toBe(false);
  });
});
