// The demo never resolves an unknown or mismatched explicit identifier to the default site.
function selectSite(sites, projectId, awardId, projectOf, hasAward) {
  const project = projectId ? sites.find(site => projectOf(site) === projectId) : undefined;
  const award = awardId ? sites.find(site => hasAward(site, awardId)) : undefined;
  if ((projectId && !project) || (awardId && !award) || (project && award && project !== award)) return undefined;
  return project ?? award ?? sites[0];
}
function ownedTicket(tickets, role, path) {
  return tickets.find(ticket => ticket.role === role && path.startsWith('/api/support/tickets/' + ticket.id + '/'));
}
module.exports = { selectSite, ownedTicket };
