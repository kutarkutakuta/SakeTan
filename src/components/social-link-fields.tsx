import { socialLinkSlots, socialUrls } from "@/lib/social-links";

export function SocialLinkFields({ initial }: { initial?: unknown }) {
  const urls = socialUrls(initial);
  return (
    <fieldset className="social-link-fields">
      <legend>
        SNS <span className="muted">任意</span>
      </legend>
      <p className="muted">X・Instagram・Facebookを各1件</p>
      {Array.from({ length: socialLinkSlots }, (_, index) => (
        <label key={index}>
          <span className="sr-only">SNSのURL {index + 1}</span>
          <input
            name="social_urls"
            type="url"
            defaultValue={urls[index] ?? ""}
            maxLength={2048}
            placeholder="https://"
          />
        </label>
      ))}
    </fieldset>
  );
}
