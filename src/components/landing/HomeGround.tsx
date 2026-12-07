/** Rings, a drifting grid and light dots behind the home page. The route mounts this once. */
export function HomeGround() {
  return (
    <div className="home-ground" aria-hidden="true">
      <span className="home-ring home-ring-a" />
      <span className="home-ring home-ring-b" />
      <span className="home-grid" />
      <span className="home-dot home-dot-a" />
      <span className="home-dot home-dot-b" />
      <span className="home-dot home-dot-c" />
    </div>
  );
}
