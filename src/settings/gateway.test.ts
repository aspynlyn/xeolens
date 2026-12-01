import assert from "node:assert/strict";
import { test } from "node:test";
import { gatewayPlatforms, resolvePlatformAccess } from "./index";

test("게이트웨이가 없으면 환경 변수 키, 그다음 저장 키를 쓴다", () => {
  assert.deepEqual(resolvePlatformAccess("chatgpt", { OPENAI_API_KEY: "sk-env" }, "sk-saved"), {
    apiKey: "sk-env",
    baseUrl: undefined,
    source: "env",
  });
  assert.deepEqual(resolvePlatformAccess("gemini", {}, "g-saved"), { apiKey: "g-saved", baseUrl: undefined, source: "saved" });
  assert.equal(resolvePlatformAccess("perplexity", {}, undefined).source, "none");
});

test("게이트웨이를 쓰면 진짜 키 대신 게이트웨이 토큰과 주소를 보낸다", () => {
  const env = { AI_GATEWAY_URL: "https://gw.acme.test/", AI_GATEWAY_TOKEN: "gw-token", OPENAI_API_KEY: "sk-env" };
  assert.deepEqual(resolvePlatformAccess("chatgpt", env, "sk-saved"), {
    apiKey: "gw-token",
    baseUrl: "https://gw.acme.test",
    source: "gateway",
  });
});

test("플랫폼별 주소가 있으면 게이트웨이 주소보다 우선한다", () => {
  const env = { AI_GATEWAY_URL: "https://gw.acme.test", AI_GATEWAY_TOKEN: "t", GEMINI_BASE_URL: "https://gw.acme.test/gemini" };
  assert.equal(resolvePlatformAccess("gemini", env, undefined).baseUrl, "https://gw.acme.test/gemini");
});

test("AI_GATEWAY_PLATFORMS 로 일부만 게이트웨이로 보내고 나머지는 직접 부른다", () => {
  const env = { AI_GATEWAY_URL: "https://gw.acme.test", AI_GATEWAY_TOKEN: "t", AI_GATEWAY_PLATFORMS: "chatgpt, gemini", PERPLEXITY_API_KEY: "p" };
  assert.deepEqual(gatewayPlatforms(env), ["chatgpt", "gemini"]);
  assert.equal(resolvePlatformAccess("gemini", env, undefined).source, "gateway");
  assert.deepEqual(resolvePlatformAccess("perplexity", env, undefined), { apiKey: "p", baseUrl: undefined, source: "env" });
});

test("토큰이 없거나 모르는 플랫폼이면 조용히 넘기지 않고 멈춘다", () => {
  assert.throws(() => resolvePlatformAccess("chatgpt", { AI_GATEWAY_URL: "https://gw.acme.test" }, undefined), /AI_GATEWAY_TOKEN/);
  assert.throws(() => gatewayPlatforms({ AI_GATEWAY_URL: "https://gw.acme.test", AI_GATEWAY_PLATFORMS: "grok" }), /grok/);
});

test("AI_GATEWAY_TOKEN_HEADER 를 주면 토큰을 그 헤더 하나로 보낸다", () => {
  const env = { AI_GATEWAY_URL: "https://gw.acme.test", AI_GATEWAY_TOKEN: "t", AI_GATEWAY_TOKEN_HEADER: "X-BF-VK" };
  assert.deepEqual(resolvePlatformAccess("gemini", env, undefined), {
    apiKey: "t",
    baseUrl: "https://gw.acme.test",
    source: "gateway",
    authHeader: "x-bf-vk",
  });
  // 게이트웨이로 안 보내는 플랫폼은 헤더 설정을 쓰지 않는다
  const partial = { ...env, AI_GATEWAY_PLATFORMS: "chatgpt", GEMINI_API_KEY: "g" };
  assert.equal(resolvePlatformAccess("gemini", partial, undefined).authHeader, undefined);
  assert.throws(() => resolvePlatformAccess("chatgpt", { ...env, AI_GATEWAY_TOKEN_HEADER: "bad header" }, undefined), /헤더 이름/);
});

test("PERPLEXITY_API: 기본은 agent, chat 이면 기본 모델이 sonar, 그 밖의 값은 멈춘다", async () => {
  const { defaultModel, perplexityApi } = await import("./index");
  assert.equal(perplexityApi({}), "agent");
  assert.equal(defaultModel("perplexity", {}), "fast");
  assert.equal(defaultModel("perplexity", { PERPLEXITY_API: "chat" }), "sonar");
  assert.equal(defaultModel("chatgpt", { PERPLEXITY_API: "chat" }), "gpt-6-luna");
  assert.throws(() => perplexityApi({ PERPLEXITY_API: "sonar" }), /agent 또는 chat/);
});
