import type {Metadata} from "next";
export const metadata:Metadata={title:"กรอกข้อมูลสมัครงาน — ยืนเดี่ยว",robots:{index:false,follow:false}};
import TalentApplyPage from "@/components/TalentApplyPage";
export default function Page(){return <TalentApplyPage initialType="full_time"/>}
