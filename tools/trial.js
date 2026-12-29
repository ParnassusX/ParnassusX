// Who the extension is when it is not from the store. Chrome gives an unpacked
// extension an identity made from its folder; a key in the manifest gives it the same
// one everywhere, so that Sash Programs knows whom to answer. The private half of the
// key was thrown away: nobody needs it, and nothing is signed with it.
const crypto = require('crypto');

const KEY = 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAqtRvJfz7WAg2J0zr2fCS9dv4s6bRfSPA0rY6wPT1lv1etmyDo466ka46z0p/GorXp/TD/Jl4+cP+Vv2HOzLp6MtWsqiV/+BAlxZQ6t7fQXxnC7AAZnIghX21g7fScKw0/QtivcK8nwgDkAKFVod0da8Ol3nBG5X46b7RGV8p5WNekO+PE0HAjI79TwFd5UQQlOXKHEXQ3DhqneDc+YlztI/lKGTK0h4G+JeFqgq/wI5KV9T1bwzlESlVq+5+108pl3WKE2uZMvbrvOG1q4/UrEIr0YDqvXKxQmLGe1QqVR1CQ0ndQhvOoYjcXRc4kL5Ns8hDQqVm1BPUuFxPImGYjwIDAQAB';
const ID = crypto.createHash('sha256').update(Buffer.from(KEY, 'base64')).digest('hex').slice(0, 32)
  .replace(/./g, digit => String.fromCharCode(97 + parseInt(digit, 16)));

module.exports = { KEY, ID };
