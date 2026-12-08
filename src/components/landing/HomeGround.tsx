/** A faint sun and three clouds behind the home page. The route mounts this once. */
export function HomeGround() {
  return (
    <div className="home-ground" aria-hidden="true">
      <span className="home-sun" />
      <span className="home-cloud home-cloud-a" />
      <span className="home-cloud home-cloud-b" />
      <span className="home-cloud home-cloud-c" />
    </div>
  );
}
