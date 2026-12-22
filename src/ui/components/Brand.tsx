import black from "../assets/lockup-black.png";
import white from "../assets/lockup-white.png";

export const Brand = () => (
  <div className="tw-mb-6">
    <img src={black} alt="LumoAuth" className="tw-block tw-h-6 tw-w-auto dark:tw-hidden" />
    <img src={white} alt="LumoAuth" className="tw-hidden tw-h-6 tw-w-auto dark:tw-block" />
  </div>
);
