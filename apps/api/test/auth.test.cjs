const assert = require('node:assert/strict');
const { createHmac } = require('node:crypto');
const { test } = require('node:test');
const { UnauthorizedException } = require('@nestjs/common');
const { AuthGuard } = require('../dist/auth.js');

const secret = 'test-secret-with-more-than-thirty-two-characters';

function signedToken(payload) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = createHmac('sha256', secret).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${signature}`;
}

function requestContext(request) {
  return { switchToHttp: () => ({ getRequest: () => request }) };
}

test('rejects expired signed sessions before looking up a user', async () => {
  process.env.JWT_SECRET = secret;
  let lookupCount = 0;
  const guard = new AuthGuard({ user: { findUnique: async () => { lookupCount += 1; return { id: 'user-1' }; } } });
  const token = signedToken({ sub: 'user-1', exp: Math.floor(Date.now() / 1000) - 1 });
  const request = { headers: { authorization: `Bearer ${token}` } };

  await assert.rejects(guard.canActivate(requestContext(request)), UnauthorizedException);
  assert.equal(lookupCount, 0);
});

test('authenticates a valid signed session and attaches the database user id', async () => {
  process.env.JWT_SECRET = secret;
  const guard = new AuthGuard({ user: { findUnique: async () => ({ id: 'user-1' }) } });
  const token = signedToken({ sub: 'user-1', exp: Math.floor(Date.now() / 1000) + 60 });
  const request = { headers: { authorization: `Bearer ${token}` } };

  assert.equal(await guard.canActivate(requestContext(request)), true);
  assert.equal(request.userId, 'user-1');
});
