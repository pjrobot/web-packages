# Changelog

## 0.1.0

First release, lifted from one app's e2e suite. The OAuth half of each stand-in is here; the
provider APIs (Google Calendar, Graph) stay the app's, as `routes`.

Differs from that app's copy:

- The stand-in Google gives a refresh token only for `access_type=offline`, and after the first
  time only with `prompt=consent`, and honours `include_granted_scopes`, as Google does. A
  suite can now tell signing in (no refresh token) from connecting.
- `POST /__sign-in-as` changes who the provider says is signing in, until `/__reset`, and
  `/__authorizations` lists what each authorisation request asked for.
- `routeToFake` and `control` for the browser side and the control endpoints.
