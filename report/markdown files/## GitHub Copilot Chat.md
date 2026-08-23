## GitHub Copilot Chat

- Extension: 0.40.1 (prod)
- VS Code: 1.112.0 (07ff9d6178ede9a1bd12ad3399074d726ebe6e43)
- OS: win32 10.0.26200 x64
- GitHub Account: roshan232853-create

## Network

User Settings:
```json
  "http.systemCertificatesNode": true,
  "github.copilot.advanced.debug.useElectronFetcher": true,
  "github.copilot.advanced.debug.useNodeFetcher": false,
  "github.copilot.advanced.debug.useNodeFetchFetcher": true
```

Connecting to https://api.github.com:
- DNS ipv4 Lookup: 20.205.243.168 (9 ms)
- DNS ipv6 Lookup: Error (4488 ms): getaddrinfo ENOTFOUND api.github.com
- Proxy URL: None (2 ms)
- Electron fetch (configured): timed out after 10 seconds
- Node.js https: timed out after 10 seconds
- Node.js fetch: Error (5966 ms): TypeError: fetch failed
    at node:internal/deps/undici/undici:14902:13
    at processTicksAndRejections (node:internal/process/task_queues:105:5)
    at n._fetch (c:\Users\rosha\.vscode\extensions\github.copilot-chat-0.40.1\dist\extension.js:5104:5227)
    at n.fetch (c:\Users\rosha\.vscode\extensions\github.copilot-chat-0.40.1\dist\extension.js:5104:4539)
    at u (c:\Users\rosha\.vscode\extensions\github.copilot-chat-0.40.1\dist\extension.js:5136:186)
    at dg._executeContributedCommand (file:///c:/Users/rosha/AppData/Local/Programs/Microsoft%20VS%20Code/07ff9d6178/resources/app/out/vs/workbench/api/node/extensionHostProcess.js:494:48675)
  Error: connect ECONNABORTED 20.205.243.168:443
      at TCPConnectWrap.afterConnect [as oncomplete] (node:net:1637:16)

Connecting to https://api.githubcopilot.com/_ping:
- DNS ipv4 Lookup: Error (32 ms): getaddrinfo ENOENT api.githubcopilot.com
- DNS ipv6 Lookup: Error (7 ms): getaddrinfo ENOTFOUND api.githubcopilot.com
- Proxy URL: None (1835 ms)
- Electron fetch (configured): Error (17 ms): Error: net::ERR_ADDRESS_UNREACHABLE
    at SimpleURLLoaderWrapper.<anonymous> (node:electron/js2c/utility_init:2:10684)
    at SimpleURLLoaderWrapper.emit (node:events:519:28)
  [object Object]
  {"is_request_error":true,"network_process_crashed":false}
- Node.js https: Error (58 ms): Error: getaddrinfo ENOTFOUND api.githubcopilot.com
    at GetAddrInfoReqWrap.onlookupall [as oncomplete] (node:dns:122:26)
- Node.js fetch: Error (42 ms): TypeError: fetch failed
    at node:internal/deps/undici/undici:14902:13
    at processTicksAndRejections (node:internal/process/task_queues:105:5)
    at n._fetch (c:\Users\rosha\.vscode\extensions\github.copilot-chat-0.40.1\dist\extension.js:5104:5227)
    at n.fetch (c:\Users\rosha\.vscode\extensions\github.copilot-chat-0.40.1\dist\extension.js:5104:4539)
    at u (c:\Users\rosha\.vscode\extensions\github.copilot-chat-0.40.1\dist\extension.js:5136:186)
    at dg._executeContributedCommand (file:///c:/Users/rosha/AppData/Local/Programs/Microsoft%20VS%20Code/07ff9d6178/resources/app/out/vs/workbench/api/node/extensionHostProcess.js:494:48675)
  Error: getaddrinfo ENOTFOUND api.githubcopilot.com
      at GetAddrInfoReqWrap.onlookupall [as oncomplete] (node:dns:122:26)

Connecting to https://copilot-proxy.githubusercontent.com/_ping:
- DNS ipv4 Lookup: Error (10 ms): getaddrinfo ENOENT copilot-proxy.githubusercontent.com
- DNS ipv6 Lookup: Error (5056 ms): getaddrinfo ENOTFOUND copilot-proxy.githubusercontent.com
- Proxy URL: None (1114 ms)
- Electron fetch (configured): Error (6600 ms): Error: net::ERR_ADDRESS_UNREACHABLE
    at SimpleURLLoaderWrapper.<anonymous> (node:electron/js2c/utility_init:2:10684)
    at SimpleURLLoaderWrapper.emit (node:events:519:28)
  [object Object]
  {"is_request_error":true,"network_process_crashed":false}
- Node.js https: Error (5008 ms): Error: getaddrinfo ENOTFOUND copilot-proxy.githubusercontent.com
    at GetAddrInfoReqWrap.onlookupall [as oncomplete] (node:dns:122:26)
- Node.js fetch: HTTP 200 (556 ms)

Connecting to https://mobile.events.data.microsoft.com: HTTP 404 (3296 ms)
Connecting to https://dc.services.visualstudio.com: timed out after 10 seconds
Connecting to https://copilot-telemetry.githubusercontent.com/_ping: HTTP 200 (892 ms)
Connecting to https://copilot-telemetry.githubusercontent.com/_ping: HTTP 200 (926 ms)
Connecting to https://default.exp-tas.com: HTTP 400 (307 ms)

Number of system certificates: 100

## Documentation

In corporate networks: [Troubleshooting firewall settings for GitHub Copilot](https://docs.github.com/en/copilot/troubleshooting-github-copilot/troubleshooting-firewall-settings-for-github-copilot).