// Resolve only registered pages. An unknown path must never render the home page with missing params.
function matchRoute(routes, path) {
  for (const route of routes) {
    const match = path.match(route.pattern);
    if (match) return { route, params: Object.fromEntries(route.names.map((name, i) => [name, match[i + 1]])) };
  }
  return null;
}
module.exports = { matchRoute };
