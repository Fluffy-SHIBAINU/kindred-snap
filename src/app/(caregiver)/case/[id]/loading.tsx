/** While a case screen is on its way: the shape of a screen (steps, a heading, two lines, a card), still, never looping. */
export default function CaseLoading() {
  const block = "rounded-card bg-paper-2";
  return (
    <div role="status" aria-label="Loading" className="skeleton-in flex flex-col gap-4 px-6 pb-4">
      <div className="flex gap-2" aria-hidden="true">
        <span className="h-8 w-10 rounded-pill bg-paper-2" />
        <span className="h-8 w-10 rounded-pill bg-paper-2" />
        <span className="h-8 w-10 rounded-pill bg-paper-2" />
      </div>
      <div aria-hidden="true" className={`${block} h-8 w-3/4`} />
      <div aria-hidden="true" className={`${block} h-5 w-full`} />
      <div aria-hidden="true" className={`${block} h-5 w-2/3`} />
      <div aria-hidden="true" className={`${block} h-28 w-full`} />
    </div>
  );
}
