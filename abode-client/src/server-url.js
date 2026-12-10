export function normalize_server_url(server_url) {
  return server_url.replace(/\/+$/, '');
}

export function build_server_endpoint(server_url, endpoint_path) {
  return `${normalize_server_url(server_url)}/${endpoint_path.replace(/^\/+/, '')}`;
}
