import { useParams } from "react-router-dom";
import { AdminLogin } from "./admin";
import { Login } from "./booking";

// /123456/login → platform admin (6-digit route code, validated by backend). /<park-slug>/login → park staff sign-in.
export function LoginSwitch() {
  const { code } = useParams();
  return /^\d{6}$/.test(code ?? "") ? <AdminLogin /> : <Login after={`/park/${code}/pos`} />;
}
