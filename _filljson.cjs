// Writes a small JS payload file that agent-browser eval can read via fetch? No —
// simplest: output the JSON string to stdout for embedding. Actually we use eval with
// a textarea setter directly. This script just prints the JSON so the shell can read it raw.
const jobs = [
  { title: 'Senior Full-Stack Engineer', company: 'Postman', location: 'Bengaluru, India', applyUrl: 'https://boards.greenhouse.io/postman/jobs/1234', description: 'Build API collaboration tools', requiredSkills: ['react', 'typescript', 'node.js'] },
  { title: 'Staff Cloud Engineer', company: 'Razorpay', location: 'Bengaluru, India', applyUrl: 'https://jobs.lever.co/razorpay/abcd', description: 'Cloud infrastructure', requiredSkills: ['aws', 'kubernetes', 'docker'] },
  { title: 'AI Platform Engineer', company: 'Flipkart', location: 'Bengaluru, India', applyUrl: 'https://myworkdayjobs.com/flipkart/job/xyz', description: 'AI platform', requiredSkills: ['python', 'typescript', 'aws'] },
];
require('fs').writeFileSync('_jobs_payload.json', JSON.stringify(jobs));
console.log('written');
