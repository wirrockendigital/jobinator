// The one place where Jobinator talks to an AI model. Everything else calls ai.complete().
// Rules: the model never gets tools; mail and web content are passed as data; personal data
// (profile, CV, certificates) only goes to a provider the user marked as allowed for it.

/**
 * @typedef {{ system?: string, prompt: string, personal?: boolean }} AiRequest
 * @typedef {{ complete(request: AiRequest): Promise<string> }} Ai
 */

/** @returns {Ai} */
export function createAi() {
  return {
    async complete() {
      throw Object.assign(new Error('no AI provider configured'), { statusCode: 503 });
    },
  };
}
