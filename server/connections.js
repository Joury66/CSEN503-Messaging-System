function createConnectionRegistry() {
  const connectionsByUserId = new Map();

  function registerConnection(userId, socket) {
    if (!connectionsByUserId.has(userId)) {
      connectionsByUserId.set(userId, new Set());
    }
    connectionsByUserId.get(userId).add(socket);
  }

  function getConnections(userId) {
    return connectionsByUserId.get(userId) ?? [];
  }

  function removeConnection(userId, socket) {
    const connections = connectionsByUserId.get(userId);
    if (!connections) return;

    connections.delete(socket);
    if (connections.size === 0) {
      connectionsByUserId.delete(userId);
    }
  }

  return { registerConnection, getConnections, removeConnection };
}

module.exports = { createConnectionRegistry };
