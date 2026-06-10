import assert from 'node:assert/strict';
import { computeDownscalePlan, scaleBorderForDownscale, recommendedMultiplier } from '../js/downscale.js';

// computeDownscalePlan: 1024 -> 256은 절반씩 두 단계 (1024 -> 512 -> 256)
{
  const plan = computeDownscalePlan(1024, 1024, 256, 256);
  assert.deepEqual(plan.steps, [{ w: 512, h: 512 }, { w: 256, h: 256 }]);
  assert.equal(plan.scaleX, 0.25);
  assert.equal(plan.scaleY, 0.25);
}

// computeDownscalePlan: 1/8 축소 -> 세 단계
{
  const plan = computeDownscalePlan(1024, 512, 128, 64);
  assert.deepEqual(plan.steps, [
    { w: 512, h: 256 },
    { w: 256, h: 128 },
    { w: 128, h: 64 },
  ]);
  assert.equal(plan.scaleX, 0.125);
  assert.equal(plan.scaleY, 0.125);
}

// computeDownscalePlan: 절반보다 큰 목표 -> 단일 단계 (임의 비율)
{
  const plan = computeDownscalePlan(300, 300, 200, 200);
  assert.deepEqual(plan.steps, [{ w: 200, h: 200 }]);
  assert.equal(plan.scaleX, 200 / 300);
  assert.equal(plan.scaleY, 200 / 300);
}

// computeDownscalePlan: 2의 거듭제곱이 아닌 비율 -> 절반 단계 후 마지막만 임의 비율
{
  const plan = computeDownscalePlan(1000, 800, 300, 240);
  assert.deepEqual(plan.steps, [{ w: 500, h: 400 }, { w: 300, h: 240 }]);
  assert.equal(plan.scaleX, 0.3);
  assert.equal(plan.scaleY, 0.3);
}

// computeDownscalePlan: 동일 크기 -> 목표 크기 단일 단계
{
  const plan = computeDownscalePlan(256, 256, 256, 256);
  assert.deepEqual(plan.steps, [{ w: 256, h: 256 }]);
  assert.equal(plan.scaleX, 1);
  assert.equal(plan.scaleY, 1);
}

// scaleBorderForDownscale: 1/4 축소 시 round 환산
{
  const border = { left: 40, right: 40, top: 20, bottom: 22 };
  const scaled = scaleBorderForDownscale(border, 0.25, 0.25);
  assert.deepEqual(scaled, { left: 10, right: 10, top: 5, bottom: 6 });
}

// scaleBorderForDownscale: 0으로 내림되는 보더는 최소 1 보장
{
  const border = { left: 1, right: 2, top: 1, bottom: 1 };
  const scaled = scaleBorderForDownscale(border, 0.125, 0.125);
  assert.deepEqual(scaled, { left: 1, right: 1, top: 1, bottom: 1 });
}

// scaleBorderForDownscale: 원본 0은 0 유지
{
  const border = { left: 0, right: 8, top: 0, bottom: 8 };
  const scaled = scaleBorderForDownscale(border, 0.5, 0.5);
  assert.deepEqual(scaled, { left: 0, right: 4, top: 0, bottom: 4 });
}

// scaleBorderForDownscale: 가로/세로 비율이 다른 경우 각각 적용
{
  const border = { left: 8, right: 8, top: 8, bottom: 8 };
  const scaled = scaleBorderForDownscale(border, 0.5, 0.25);
  assert.deepEqual(scaled, { left: 4, right: 4, top: 2, bottom: 2 });
}

// recommendedMultiplier: 1024 -> 256은 0.25 (= 1/k)
{
  assert.equal(recommendedMultiplier(1024, 256), 0.25);
}

// recommendedMultiplier: 소수 4자리 반올림
{
  assert.equal(recommendedMultiplier(3, 1), 0.3333);
  assert.equal(recommendedMultiplier(1024, 341), 0.333);
}

// recommendedMultiplier: origW가 0이면 1 반환
{
  assert.equal(recommendedMultiplier(0, 256), 1);
}

console.log('downscale.test.mjs: all tests passed');
