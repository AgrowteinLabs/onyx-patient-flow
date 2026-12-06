import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/api-request";

const terms = "I, hereby declare that I am voluntarily sharing my Aadhaar number and demographic information issued by UIDAI, with National Health Authority (NHA) for the sole purpose of creation of ABHA number. I understand that my ABHA number can be used and shared for purposes as may be notified by ABDM from time to time including provision of healthcare services. Further, I am aware that my personal identifiable information (Name, Address, Age, Date of Birth, Gender and Photograph) may be made available to the entities working in the National Digital Health Ecosystem (NDHE) which inter alia includes stakeholders and entities such as healthcare professionals (e.g. doctors), facilities (e.g. hospitals, laboratories) and data fiduciaries (e.g. health programmes), which are registered with or linked to the Ayushman Bharat Digital Mission (ABDM), and various processes there under. I authorize NHA to use my Aadhaar number for performing Aadhaar based authentication with UIDAI as per the provisions of the Aadhaar (Targeted Delivery of Financial and other Subsidies, Benefits and Services) Act, 2016 for the aforesaid purpose. I understand that UIDAI will share my e-KYC details, or response of “Yes” with NHA upon successful authentication. I have been duly informed about the option of using other IDs apart from Aadhaar; however, I consciously choose to use Aadhaar number for the purpose of availing benefits across the NDHE. I am aware that my personal identifiable information excluding Aadhaar number / VID number can be used and shared for purposes as mentioned above. I reserve the right to revoke the given consent at any point of time as per provisions of Aadhaar Act and Regulations.";

const declarations = [
  "I am voluntarily sharing my Aadhaar Number / Virtual ID issued by the Unique Identification Authority of India (“UIDAI”), and my demographic information for the purpose of creating an Ayushman Bharat Health Account number (“ABHA number”) and Ayushman Bharat Health Account address (“ABHA Address”). I authorize NHA to use my Aadhaar number / Virtual ID for performing Aadhaar based authentication with UIDAI as per the provisions of the Aadhaar (Targeted Delivery of Financial and other Subsidies, Benefits and Services) Act, 2016 for the aforesaid purpose. I understand that UIDAI will share my e-KYC details, or response of “Yes” with NHA upon successful authentication.",
  "I intend to create Ayushman Bharat Health Account Number (“ABHA number”) and Ayushman Bharat Health Account address (“ABHA Address”) using document other than Aadhaar. (Click here to proceed further)",
  "I consent to usage of my ABHA address and ABHA number for linking of my legacy (past) health records and those which will be generated during this encounter.",
  "I authorize the sharing of all my health records with healthcare provider(s) for the purpose of providing healthcare services to me during this encounter.",
  "I consent to the anonymization and subsequent use of my health records for public health purposes.",
];

export function AbdmConsentStep({ beneficiary, onAgree }: { beneficiary: string; onAgree: () => void }) {
  const [operator, setOperator] = useState("");
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [agreed, setAgreed] = useState(false);
  const [checked, setChecked] = useState([false, false, false, false, false]);
  const [operatorConfirmed, setOperatorConfirmed] = useState(false);
  const [beneficiaryConfirmed, setBeneficiaryConfirmed] = useState(false);

  useEffect(() => {
    let active = true;
    apiRequest<{ name?: string }>("/view/user", { method: "GET" }).then((user) => {
      if (!active) return;
      setOperator(user.name?.trim() || "");
      setFailed(!user.name?.trim());
    }).catch(() => {
      if (active) setFailed(true);
    });
    return () => { active = false; };
  }, [attempt]);

  const complete = agreed && checked.every((value, index) => value === (index !== 1))
    && operatorConfirmed && beneficiaryConfirmed && !!operator && !!beneficiary.trim();

  return (
    <div className="space-y-4 text-left text-sm">
      <section className="space-y-2">
        <h3 className="font-semibold">Terms and Conditions</h3>
        <p>{terms}</p>
        <label className="flex items-start gap-2">
          <input type="checkbox" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} />
          I agree
        </label>
      </section>
      <fieldset className="space-y-3">
        <legend className="font-semibold">I hereby declare that:</legend>
        {declarations.map((text, index) => (
          <label key={text} className="flex items-start gap-2">
            <input type="checkbox" checked={checked[index]} disabled={index === 1}
              onChange={(event) => {
                const value = event.target.checked;
                setChecked((current) => current.map((item, position) => position === index ? value : item));
              }} />
            <span>{text}</span>
          </label>
        ))}
      </fieldset>
      <fieldset className="space-y-3">
        <legend className="font-semibold">Confirmations</legend>
        {operator ? (
          <label className="flex items-start gap-2">
            <input type="checkbox" checked={operatorConfirmed} onChange={(event) => setOperatorConfirmed(event.target.checked)} />
            <span>I, {operator}, confirm that I have duly informed and explained the beneficiary of the contents of consent for aforementioned purposes.</span>
          </label>
        ) : failed ? (
          <div role="alert">
            <p>Unable to load the signed-in operator name.</p>
            <Button type="button" variant="outline" onClick={() => {
              setFailed(false);
              setAttempt((current) => current + 1);
            }}>Retry</Button>
          </div>
        ) : <p role="status">Loading the signed-in operator name…</p>}
        <label className="flex items-start gap-2">
          <input type="checkbox" checked={beneficiaryConfirmed} disabled={!beneficiary.trim()}
            onChange={(event) => setBeneficiaryConfirmed(event.target.checked)} />
          <span>I, {beneficiary}, have been explained about the consent as stated above and hereby provide my consent for the aforementioned purposes.</span>
        </label>
      </fieldset>
      <Button type="button" disabled={!complete} onClick={onAgree}>Continue</Button>
    </div>
  );
}
