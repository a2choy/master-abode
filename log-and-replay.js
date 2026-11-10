function log_action(game, player, action, payload, result) {
  game.combat_log.push({
    player_id: player.player_id,
    action,
    payload,
    result
  });
}

module.exports = {
  log_action
};
