import { Redirect, useLocalSearchParams } from "expo-router";

function firstParam(value: string | string[] | undefined) {
  if (Array.isArray(value)) return value[0] || "";
  return typeof value === "string" ? value : "";
}

export default function Index() {
  const params = useLocalSearchParams<{
    code?: string | string[];
    id_token?: string | string[];
    access_token?: string | string[];
    error?: string | string[];
    error_description?: string | string[];
    state?: string | string[];
  }>();

  const code = firstParam(params.code);
  const idToken = firstParam(params.id_token);
  const accessToken = firstParam(params.access_token);
  const error = firstParam(params.error);
  const errorDescription = firstParam(params.error_description);
  const state = firstParam(params.state);

  const hasOauthParams = Boolean(
    code ||
    idToken ||
    accessToken ||
    error ||
    errorDescription ||
    state,
  );

  if (hasOauthParams) {
    return (
      <Redirect
        href={{
          pathname: "/oauthredirect",
          params: {
            code,
            id_token: idToken,
            access_token: accessToken,
            error,
            error_description: errorDescription,
            state,
          },
        }}
      />
    );
  }

  return <Redirect href="/(tabs)" />;
}
