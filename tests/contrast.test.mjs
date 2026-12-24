import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const css = await readFile(new URL('../src/styles/classic.css', import.meta.url), 'utf8');
const escape = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function property(selector, name) {
  const block = css.match(new RegExp('^' + escape(selector) + '\\s*\\{([^}]+)\\}', 'm'));
  assert.ok(block, 'Missing CSS selector: ' + selector);
  const declaration = block[1].match(new RegExp('(?:^|;)\\s*' + escape(name) + ':\\s*([^;]+)'));
  assert.ok(declaration, 'Missing CSS property: ' + selector + ' ' + name);
  return declaration[1].trim();
}
function rgb(hex) {
  let value = hex.slice(1);
  if (value.length === 3 || value.length === 4) value = [...value].map(x => x+x).join('');
  assert.match(value, /^(?:[0-9a-f]{6}|[0-9a-f]{8})$/i);
  const channels = value.match(/../g).map(x => parseInt(x, 16) / 255);
  return [...channels.slice(0,3), channels[3] ?? 1];
}
function over(top, bottom) {
  const a = top[3];
  return [...top.slice(0,3).map((x,i) => x*a + bottom[i]*(1-a)), 1];
}
function luminance(color) {
  return color.slice(0,3).map(x => x <= .04045 ? x/12.92 : ((x+.055)/1.055)**2.4)
    .reduce((sum,x,i) => sum+x*[.2126,.7152,.0722][i],0);
}
const white = rgb('#fff');
const black = rgb('#000');
function contrast(foreground, background) {
  const a=luminance(foreground), b=luminance(background);
  return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
}
function colors(text) {
  return [...text.matchAll(/#[0-9a-f]{3,8}\b/gi)].map(x=>rgb(x[0]));
}
function gradient(selector, propertyName='background') {
  const value=property(selector,propertyName);
  const layers=[...value.matchAll(/(?<!repeating-)linear-gradient\(([^)]*)\)/g)];
  assert.ok(layers.length, 'Missing foreground contrast gradient for ' + selector);
  return layers.flatMap(layer=>colors(layer[1]));
}
function check(foreground, backgrounds, label, min=4.5) {
  assert.ok(backgrounds.length, label + ': no background colors');
  for (const background of backgrounds) {
    // Test translucent stops against both light and dark substrates; the
    // contrast must not rely on a decorative texture or text shadow.
    for(const substrate of [white,black]) {
      const ratio = contrast(rgb(foreground),over(background,substrate));
      assert.ok(ratio >= min, label + ': contrast ' + ratio.toFixed(2) + ' < '+min);
    }
  }
}

test('navigation text and button labels meet AA contrast across leather gradient stops',()=>{
  const nav = gradient('.navigation-bar').map(bg=>over(rgb('#ffffff05'),bg));
  check(property('.navigation-bar','color'),nav,'navigation title');
  check(property('.transfer-button','color'),nav,'Move label');
  check(property('.classic-button','color'),gradient('.classic-button__face'),'classic button');
  check(property('.classic-button','color'),gradient('.classic-button--back::before'),'back button edge');
});

test('small paper text and toolbar labels meet AA contrast on their backgrounds',()=>{
  const paper=rgb(property(':root','--paper'));
  const paperStops=[paper,...gradient('.paper','background-image').map(bg=>over(rgb('#82581304'),over(bg,paper)))];
  for(const selector of ['.note-date','.note-row__preview','.empty-notes']) {
    check(property(selector,'color'),paperStops,selector);
  }
  const toolbar=gradient('.toolbar');
  check(property('.toolbar','color'),toolbar,'toolbar count');
  check(property('.toolbar-link','color'),toolbar,'toolbar link');
});

test('search placeholder reaches AA text contrast and clear glyph reaches non-text contrast',()=>{
  check(property('.classic-search input::placeholder','color'),gradient('.classic-search input'),'search placeholder');
  check(property('.classic-search button svg','color'),[rgb(property('.classic-search button svg','background'))],'clear search glyph',3);
});

test('dialog text and action labels meet AA contrast across gradient stops',()=>{
  check(property('.classic-alert','color'),gradient('.classic-alert'),'dialog text');
  check(property('.classic-alert__actions button','color'),gradient('.classic-alert__actions button'),'dialog buttons');
  check(property('.classic-alert__actions button','color'),gradient('.classic-alert__actions .classic-alert__delete'),'delete button');
});
