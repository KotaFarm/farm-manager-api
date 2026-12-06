import { codeByBrowser, codeErrorMessage, sendPhoneCode } from '../../src/lib/phoneCode.web';

const mockFb = {
  initializeApp: jest.fn(() => 'app'),
  auth: { useDeviceLanguage: jest.fn() },
  getAuth: jest.fn(),
  verifiers: [] as { clear: jest.Mock; args: unknown[] }[],
  signInWithPhoneNumber: jest.fn(),
  signOut: jest.fn(async () => undefined),
};
jest.mock('firebase/app', () => ({ initializeApp: (...a: unknown[]) => mockFb.initializeApp(...(a as [])) }));
jest.mock('firebase/auth', () => ({
  getAuth: (...a: unknown[]) => {
    mockFb.getAuth(...a);
    return mockFb.auth;
  },
  RecaptchaVerifier: jest.fn().mockImplementation((...args: unknown[]) => {
    const v = { clear: jest.fn(), args };
    mockFb.verifiers.push(v);
    return v;
  }),
  signInWithPhoneNumber: (...a: unknown[]) => mockFb.signInWithPhoneNumber(...a),
  signOut: (...a: unknown[]) => mockFb.signOut(...(a as [])),
}));

const nodes: Record<string, { id: string }> = {};
const body = { appendChild: jest.fn((n: { id: string }) => (nodes[n.id] = n)) };
(globalThis as unknown as { document: unknown }).document = {
  getElementById: (id: string) => nodes[id] ?? null,
  createElement: () => ({ id: '' }),
  body,
};

describe('phone codes on the web (Firebase)', () => {
  test('texts the code with an invisible reCAPTCHA, then trades the typed code for an ID token', async () => {
    const user = { getIdToken: jest.fn(async () => 'id-token') };
    const confirm = jest.fn(async () => ({ user }));
    mockFb.signInWithPhoneNumber.mockResolvedValue({ confirm });
    const check = await sendPhoneCode('+919876543210');
    expect(mockFb.initializeApp).toHaveBeenCalledWith(expect.objectContaining({ apiKey: expect.any(String) }), 'phone-codes');
    expect(mockFb.auth.useDeviceLanguage).toHaveBeenCalled();
    const [verifier] = mockFb.verifiers;
    expect(verifier.args[2]).toEqual({ size: 'invisible' });
    expect(verifier.clear).toHaveBeenCalled();
    expect(mockFb.signInWithPhoneNumber).toHaveBeenCalledWith(mockFb.auth, '+919876543210', verifier);
    expect(await check('123456')).toBe('id-token');
    expect(confirm).toHaveBeenCalledWith('123456');
    expect(mockFb.signOut).toHaveBeenCalledWith(mockFb.auth);
  });

  test('loads Firebase once and reuses the reCAPTCHA box; a failed send still clears the verifier', async () => {
    mockFb.signInWithPhoneNumber.mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'auth/too-many-requests' }));
    await expect(sendPhoneCode('+919876543210')).rejects.toMatchObject({ code: 'auth/too-many-requests' });
    expect(mockFb.initializeApp).toHaveBeenCalledTimes(1);
    expect(body.appendChild).toHaveBeenCalledTimes(1);
    expect(mockFb.verifiers.at(-1)?.clear).toHaveBeenCalled();
  });

  test("Firebase's errors in plain words", () => {
    const err = (code: string) => codeErrorMessage(Object.assign(new Error('x'), { code }));
    expect(err('auth/invalid-verification-code')).toMatch(/Wrong code/);
    expect(err('auth/code-expired')).toMatch(/expired/);
    expect(err('auth/too-many-requests')).toMatch(/Too many codes/);
    expect(err('auth/quota-exceeded')).toMatch(/Too many codes/);
    expect(err('auth/network-request-failed')).toBe('No internet connection');
    expect(err('auth/other')).toMatch(/Couldn't send/);
    expect(codeErrorMessage(null)).toMatch(/Couldn't send/);
  });

  test('the phone-only part refuses on the web', async () => {
    await expect(codeByBrowser('+919876543210')).rejects.toThrow(/directly/);
  });
});
