/** Sign-up, as the public pages use it: what is already taken has a code the site can say, and a server where it is closed says so first. */
import * as crypto from 'crypto';
import { Harness, hex, PLACEHOLDER, RUN_DB } from './harness';

(RUN_DB ? describe : describe.skip)('sign-up', () => {
  let h: Harness;
  const form = (over = {}) => ({ name: 'Resto', neq: String(crypto.randomInt(1_000_000_000, 9_999_999_999)), noTPS: PLACEHOLDER.noTPS, noTVQ: PLACEHOLDER.noTVQ, adminUsername: `adm-${hex(4)}`, adminPassword: `Adm-${hex(10)}`, ...over });
  const signUp = (body: object) => h.api('POST', '/operators/register', body);
  afterEach(() => h.stop());

  it('open: a business or a username already there is refused by name, even when two people sign up at once', async () => {
    h = await Harness.start();
    expect((await h.api('GET', '/operators/register')).body).toEqual({ open: true });
    const first = form();
    expect((await signUp(first)).status).toBe(201);
    expect(await signUp(form({ neq: first.neq }))).toMatchObject({ status: 409, body: { error: 'neq_taken' } });
    expect(await signUp(form({ adminUsername: first.adminUsername }))).toMatchObject({ status: 409, body: { error: 'username_taken' } });
    for (const [same, error] of [['neq', 'neq_taken'], ['adminUsername', 'username_taken']] as const) {
      const one = form();
      const answers = await Promise.all([one, form({ [same]: one[same] }), form({ [same]: one[same] })].map(signUp));
      expect(answers.map((a) => a.status).sort()).toEqual([201, 409, 409]);
      expect(answers.filter((a) => a.status === 409).map((a) => a.body.error)).toEqual([error, error]);
    }
  });

  it('closed: the public pages are told before anyone fills a form, and the form is refused', async () => {
    h = await Harness.start({ QCMEV_PUBLIC_REGISTRATION: 'false' });
    expect((await h.api('GET', '/operators/register')).body).toEqual({ open: false });
    expect((await signUp(form())).status).toBe(403);
  });
});
