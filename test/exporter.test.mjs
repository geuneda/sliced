import assert from 'node:assert/strict';
import { toUnityRect, buildJsonExport, buildUnityEditorScript } from '../js/exporter.js';

// toUnityRect: 좌상단 원점 -> 좌하단 원점 변환
{
  const r = toUnityRect({ id: 'a', name: 'sprite_0', x: 10, y: 20, w: 30, h: 40 }, 100);
  assert.deepEqual(r, { x: 10, y: 40, width: 30, height: 40 });
}

// 이미지 상단에 붙은 rect
{
  const r = toUnityRect({ id: 'b', name: 'sprite_1', x: 0, y: 0, w: 16, h: 16 }, 64);
  assert.deepEqual(r, { x: 0, y: 48, width: 16, height: 16 });
}

// 이미지 하단에 붙은 rect -> unity y = 0
{
  const r = toUnityRect({ id: 'c', name: 'sprite_2', x: 5, y: 48, w: 8, h: 16 }, 64);
  assert.deepEqual(r, { x: 5, y: 0, width: 8, height: 16 });
}

// 이미지 전체 rect
{
  const r = toUnityRect({ id: 'd', name: 'full', x: 0, y: 0, w: 64, h: 64 }, 64);
  assert.deepEqual(r, { x: 0, y: 0, width: 64, height: 64 });
}

// buildJsonExport 구조 검증
{
  const rects = [
    { id: '1', name: 'sprite_0', x: 0, y: 0, w: 16, h: 16 },
    { id: '2', name: 'sprite_1', x: 16, y: 32, w: 16, h: 32 }
  ];
  const json = buildJsonExport(rects, 128, 64, 'atlas');

  assert.deepEqual(json.texture, { name: 'atlas', width: 128, height: 64 });
  assert.equal(json.sprites.length, 2);

  assert.equal(json.sprites[0].name, 'sprite_0');
  assert.deepEqual(json.sprites[0].unityRect, { x: 0, y: 48, width: 16, height: 16 });
  assert.deepEqual(json.sprites[0].topLeftRect, { x: 0, y: 0, w: 16, h: 16 });

  assert.equal(json.sprites[1].name, 'sprite_1');
  assert.deepEqual(json.sprites[1].unityRect, { x: 16, y: 0, width: 16, height: 32 });
  assert.deepEqual(json.sprites[1].topLeftRect, { x: 16, y: 32, w: 16, h: 32 });

  assert.doesNotThrow(() => JSON.stringify(json));
}

// 빈 rects
{
  const json = buildJsonExport([], 32, 32, 'empty');
  assert.deepEqual(json.sprites, []);
}

// buildUnityEditorScript 스모크 테스트
{
  const rects = [
    { id: '1', name: 'sprite_0', x: 0, y: 0, w: 16, h: 16 },
    { id: '2', name: 'hero "x"', x: 16, y: 16, w: 16, h: 16 }
  ];
  const cs = buildUnityEditorScript(rects, 64, 64, 'atlas', { pixelsPerUnit: 32, pivot: 'BottomLeft' });

  for (const token of [
    'SpriteDataProviderFactories',
    'GetSpriteEditorDataProvider',
    'InitSpriteEditorDataProvider',
    'SetSpriteRects',
    'dataProvider.Apply()',
    'importer.SaveAndReimport()',
    'SpriteImportMode.Multiple',
    'ISpriteNameFileIdDataProvider',
    'Tools/Sprite Slicer/Apply Slices',
    'UnityEditor.U2D.Sprites'
  ]) {
    assert.ok(cs.includes(token), `missing token: ${token}`);
  }

  assert.ok(cs.includes('SpriteAlignment.BottomLeft'));
  assert.ok(cs.includes('new Vector2(0f, 0f)'));
  assert.ok(cs.includes('PixelsPerUnit = 32f'));
  // y=0,h=16,imageHeight=64 -> unity y=48
  assert.ok(cs.includes('new Rect(0f, 48f, 16f, 16f)'));
  // 이름의 따옴표 이스케이프
  assert.ok(cs.includes('new SliceData("hero \\"x\\""'));
}

// 기본 옵션 (pivot 미지정 -> Center, ppu 100)
{
  const cs = buildUnityEditorScript([{ id: '1', name: 's', x: 0, y: 0, w: 8, h: 8 }], 8, 8, 't');
  assert.ok(cs.includes('SpriteAlignment.Center'));
  assert.ok(cs.includes('new Vector2(0.5f, 0.5f)'));
  assert.ok(cs.includes('PixelsPerUnit = 100f'));
}

console.log('exporter.test.mjs: all tests passed');
