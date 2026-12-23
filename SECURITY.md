# Security policy

## Report a vulnerability

Please report security problems in private, and do not open a public issue or pull request for them.

Send an email to [security@lumoauth.dev](mailto:security@lumoauth.dev). If this repository shows a **Report a vulnerability** button on its **Security** tab, you can use that instead.

Tell us what an attacker could do, and give us the steps to repeat the problem. The version or commit that you tested also helps. Please leave out real API keys, tokens and personal data.

If you think that one of your own LumoAuth API keys has leaked, do not wait for our answer. Revoke the key in the LumoAuth portal under **Developer tools → API keys**, then connect the organization again with a new key.

## Supported versions

We fix security problems in the latest version, on the default branch.

## What this policy covers

This policy covers the code in this repository. That includes the settings pages, the functions, the build handler, and the code in `templates/` that the extension puts into the prompt.

We are especially interested in problems of these kinds:

- A person or a build can read the API key of a connected organization.
- A member of one Netlify team can read or change the setup of another team.
- A build can register an address that does not belong to its own project.
- An application that follows the prompt accepts a token that it should refuse, such as a token from a preview in production.

You can send problems in the LumoAuth service to the same address. Problems in Netlify itself should go to Netlify.

## Testing

Please test only with Netlify teams and LumoAuth organizations that belong to you. Do not read or change the data of other people, and do not run tests that could slow down or stop the service.
