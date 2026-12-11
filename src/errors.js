// -----------------------------------------------------------------------------
// The failure of an action or a scene action. Gladys shows in green what a
// handler returns and in red what it throws: every failure throws this, with
// the multi-language text as its message, so the user reads it in their
// language.
// -----------------------------------------------------------------------------

export class ActionFailure extends Error {
  /** @param {Record<string, string>} text { en, fr, de, es } */
  constructor(text) {
    super(text.en);
    this.name = 'ActionFailure';
    this.message = text;
  }
}
