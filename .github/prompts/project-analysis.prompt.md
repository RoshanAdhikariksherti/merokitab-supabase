---
name: project-analysis
description: Analyze the entire project codebase to identify errors, bugs, problems, and potential issues. Use when: reviewing code quality, debugging, finding linting errors, checking for security vulnerabilities, or assessing overall project health.
---

# Project Analysis Prompt

Analyze the project completely and find out the errors and problems in the project.

## Steps to Follow:

1. **Explore the Project Structure**: Use directory listing and file reading tools to understand the project layout, key configuration files (package.json, tsconfig.json, metro.config.js, etc.), and overall architecture.

2. **Check for Build Errors**: Attempt to build the project using appropriate commands (e.g., `npm run build`, `expo build`, or platform-specific builds). Capture and report any compilation errors.

3. **Linting and Code Quality**: Run linting tools like ESLint to identify code style issues, unused variables, potential bugs, and other code quality problems.

4. **Test Execution**: Run the test suite (unit tests, integration tests, e2e tests) and report any failing tests, including error messages and stack traces.

5. **Dependency Analysis**: Check for outdated dependencies, security vulnerabilities using tools like `npm audit`, and ensure compatibility.

6. **Configuration Validation**: Verify that configuration files are syntactically correct and properly set up for the project type (React Native/Expo).

7. **Security Scan**: Look for common security issues in the code, such as hardcoded secrets, insecure API calls, or vulnerable patterns.

8. **Performance Review**: Identify potential performance bottlenecks, memory leaks, or inefficient code patterns.

9. **Other Issues**: Search for TODO comments, FIXME notes, console.log statements, and other indicators of incomplete work or debugging remnants.

10. **Server and Backend Analysis**: If applicable, check server-side code for errors, database issues, and API problems.

## Output Format:

Provide a comprehensive report structured as follows:

- **Summary**: High-level overview of the project's health.
- **Critical Issues**: Errors that prevent the project from running or building.
- **Warnings**: Potential problems that should be addressed.
- **Code Quality Issues**: Linting errors, style violations.
- **Test Failures**: Details of failing tests.
- **Dependencies**: Outdated or vulnerable packages.
- **Security Concerns**: Identified vulnerabilities.
- **Performance Notes**: Suggestions for optimization.
- **Recommendations**: Actionable steps to fix identified problems.

Include file paths, line numbers, and code snippets where relevant. Prioritize issues by severity and provide estimated effort to fix.