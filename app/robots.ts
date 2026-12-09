import type {MetadataRoute} from "next";
import {headers} from "next/headers";
export default async function robots():Promise<MetadataRoute.Robots>{
  const host=(await headers()).get("host")?.split(":")[0];
  const privatePaths=["/login","/auth/","/api/","/applications","/dashboard","/admin","/owner","/people","/profile","/payroll","/office-ai","/internship/apply","/internship/homework","/apply/team/form"];
  return {rules:host==="www.yuendeaw.com"||host==="yuendeaw.com"
    ?{userAgent:"*",allow:"/",disallow:privatePaths}
    :{userAgent:"*",allow:["/internship","/join-crew/","/apply/team$","/_next/static/","/_next/image"],disallow:["/","/internship/apply","/internship/homework","/apply/team/form"]},
    sitemap:"https://people.yuendeaw.com/sitemap.xml"};
}
