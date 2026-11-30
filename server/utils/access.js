// A user can open a document if they own it or it was shared with them.
function canAccess(userId) {
    return { $or: [{ owner: userId }, { collaborators: userId }] };
}

module.exports = { canAccess };
